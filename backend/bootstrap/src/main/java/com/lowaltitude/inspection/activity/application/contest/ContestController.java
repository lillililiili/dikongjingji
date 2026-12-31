package com.lowaltitude.inspection.activity.application.contest;

import static com.lowaltitude.inspection.activity.application.contest.ContestRules.*;
import static com.lowaltitude.inspection.activity.application.contest.ContestRules.Error.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.lowaltitude.inspection.ops.OpsActors;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@ConditionalOnProperty(prefix="spring.datasource",name="url")
public class ContestController {
    static final String OPS="/api/v1/ops/contests/";
    private final OpsActors actors;
    private final ContestCatalog catalog;
    private final ContestAwards awards;
    private final JdbcTemplate db;
    private final OpsMediaService media;

    public ContestController(OpsActors actors,ContestCatalog catalog,JdbcTemplate db,OpsMediaService media,ContestAwards awards) {
        this.awards=awards;
        this.actors=actors;
        this.catalog=catalog;
        this.db=db;
        this.media=media;
    }

    @GetMapping("/api/v1/contests/event")
    ResponseEntity<?> event(@RequestParam UUID activityId, @RequestParam(required=false) String cityCode,
                            @RequestParam(defaultValue="false") boolean rulePages) {
        ObjectNode event = catalog.read(activityId,cityCode,false);
        String rules = event.path("rules").asText("");
        var pages = event.putArray("pages");
        if (rulePages && rules.startsWith(FILES)) {
            var docs = db.query("""
                    select f.document from activity_contest_file f join activity_contest c on f.id=any(c.assets)
                    where c.activity_id=? and f.id=? and f.media_type='application/pdf'
                    """, (rs, row) -> rs.getBytes(1), activityId, UUID.fromString(rules.substring(FILES.length())));
            int total = docs.isEmpty() ? 0 : ContestRulePages.count(docs.getFirst());
            for (int n=1; n<=total; n++) pages.addObject().put("number",n).put("src",rules+"?page="+n);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("event",event));
    }
    @GetMapping(OPS+"defaults")
    ObjectNode initial(Authentication auth) {
        var actor=actors.operator(auth);
        return defaults().put("canIssue",awards.issuer(actor.accountId())).put("canChoose",true).put("activityVersion",0).put("frozen",false);
    }
    @GetMapping(OPS+"settings")
    ObjectNode settings(Authentication auth,@RequestParam UUID activityId) {
        var actor=actors.operator(auth);
        return catalog.read(activityId,null,true).put("canIssue",awards.issuer(actor.accountId()));
    }
    @GetMapping(OPS+"summary")
    ObjectNode summary(Authentication auth) {
        actors.operator(auth);
        return catalog.summary();
    }
    @PostMapping(OPS+"configure")
    ObjectNode configure(Authentication auth,@RequestBody ObjectNode body) {
        var actor=actors.operator(auth);
        if(body.path("certEnabled").asBoolean())awards.requireIssuer(actor.accountId());
        return catalog.change(actor,body,false).put("canIssue",awards.issuer(actor.accountId()));
    }
    @PostMapping(OPS+"copy")
    ObjectNode copy(Authentication auth,@RequestBody ObjectNode body) {
        return catalog.change(actors.operator(auth),body,true);
    }

    @PostMapping(OPS+"files")
    Map<String,String> upload(Authentication auth,@RequestPart("file") MultipartFile file) throws IOException {
        var actor=actors.operator(auth);
        UUID id=UUID.randomUUID();
        boolean pdf="application/pdf".equals(file.getContentType());
        FILE.check(!file.isEmpty() && file.getSize()<=(pdf?6:32)*1024L*1024);
        byte[] bytes=file.getBytes();
        String type, key=null;
        if(pdf) {
            type="application/pdf";
            FILE.check(bytes.length>=8 && new String(bytes,0,5,StandardCharsets.US_ASCII).equals("%PDF-")
                    && new String(bytes,Math.max(0,bytes.length-1024),Math.min(1024,bytes.length),
                                  StandardCharsets.ISO_8859_1).contains("%%EOF"));
        } else {
            var uploaded=media.upload(bytes,actor);
            type=uploaded.contentType();
            key=uploaded.fileName();
        }
        db.update("insert into activity_contest_file(id,operator_id,media_type,storage_key,document) values(?,?,?,?,?)",
                id,actor.accountId(),type,key,pdf?bytes:null);
        return Map.of("url",FILES+id);
    }

    @GetMapping(OPS+"files/{id}")
    ResponseEntity<Resource> preview(Authentication auth,@PathVariable UUID id) {
        actors.operator(auth);
        return file(id,false);
    }

    // Wait before reading the PDF so queued requests do not hold a copy of the document.
    private final Semaphore renderSlots = new Semaphore(2, true);

    @GetMapping(FILES+"{id}")
    ResponseEntity<Resource> published(@PathVariable UUID id, @RequestParam(required=false) Integer page) {
        if (page == null) return file(id,true);
        MISSING.check(page > 0);
        try {
            if (renderSlots.tryAcquire(3, TimeUnit.SECONDS)) {
                try {
                    return renderPage(id, page);
                } finally {
                    renderSlots.release();
                }
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.RETRY_AFTER, "1").build();
    }

    private ResponseEntity<Resource> renderPage(UUID id, int page) {
        var original = file(id,true);
        MISSING.check(MediaType.APPLICATION_PDF.equals(original.getHeaders().getContentType()));
        var document = (ByteArrayResource)original.getBody();
        byte[] image = ContestRulePages.jpeg(document.getByteArray(), page);
        MISSING.check(image != null);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.IMAGE_JPEG).body(new ByteArrayResource(image));
    }
    private ResponseEntity<Resource> file(UUID id,boolean published) {
        String sql="select media_type,storage_key,document from activity_contest_file f where f.id=?";
        if(published)sql+="""
             and (exists(select 1 from activity_contest c join activity a on a.id=c.activity_id
                join identity_organization o on a.organizer_id=o.id join platform_city p on p.city_code=a.city_code
                where f.id=any(c.assets) and
            """+ContestCatalog.VISIBLE+"""
             ) or exists(select 1 from activity_contest_certificate cc
                 where cc.revoked_at is null
                   and cc.printing->>'background'='/api/v1/contest-files/'||f.id::text))
             """;
        var rows=db.query(sql,(rs,n)->{
            boolean pdf=rs.getString(2)==null;
            Resource content=pdf?new ByteArrayResource(rs.getBytes(3)):media.open(rs.getString(2)).content();
            var response=ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .header("X-Content-Type-Options","nosniff")
                    .header("Content-Security-Policy","default-src 'none'; sandbox")
                    .contentType(MediaType.parseMediaType(rs.getString(1)));
            if(pdf)response.header("Content-Disposition","attachment; filename=rules.pdf");
            return response.body(content);
        },id);
        MISSING.check(!rows.isEmpty());
        return rows.getFirst();
    }
}
