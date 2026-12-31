package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.Circle.*;

import java.util.Map;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/circle")
@ConditionalOnProperty(prefix="spring.datasource",name="url")
class CircleController {
    private static final String IDENTITY = "X-Circle-Identity";
    private final CircleSession identities;
    private final CircleReader reader;
    private final CircleWriter writer;
    private final CircleInbox inbox;
    private final CircleMessenger messenger;

    CircleController(CircleSession identities,CircleReader reader,CircleWriter writer,CircleInbox inbox,CircleMessenger messenger) {
        this.identities=identities;
        this.reader=reader;
        this.writer=writer;
        this.inbox=inbox;
        this.messenger=messenger;
    }

    @GetMapping("/feed")
    Feed feed(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
              @RequestParam(defaultValue="ALL") String category,@RequestParam(defaultValue="ALL") String cityCode,
              @RequestParam(defaultValue="LATEST") String sort,@RequestParam(defaultValue="ALL") String scope,
              @RequestParam(defaultValue="") String keyword,
              @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="15") int size) {
        return reader.feed(identities.viewer(auth,kind),new Filter(category,cityCode,sort,scope,keyword),page,size);
    }

    @GetMapping("/profile")
    Home profile(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                 @RequestParam(required=false) UUID userId,
                 @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="15") int size) {
        return reader.home(identities.viewer(auth,kind),userId,page,size);
    }

    @GetMapping("/post")
    Detail post(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,@RequestParam UUID id,
                @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="15") int size) {
        return reader.detail(identities.viewer(auth,kind),id,page,size);
    }

    @GetMapping("/{list:followers|following|blocked}")
    People people(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,@PathVariable String list,
                  @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="15") int size) {
        return reader.people(identities.require(auth,kind),list,page,size);
    }

    @PostMapping("/profile")
    Map<String,Profile> update(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                               @RequestBody EditProfile form) {
        return Map.of("profile",writer.update(identities.require(auth,kind),form));
    }

    @PostMapping("/save")
    Map<String,Post> save(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                          @RequestHeader("Idempotency-Key") UUID key,@RequestBody Save input) {
        return Map.of("post",writer.save(identities.require(auth,kind),input,key));
    }

    @PostMapping("/comment")
    Map<String,Comment> comment(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                                @RequestHeader("Idempotency-Key") UUID key,@RequestBody Reply input) {
        return Map.of("comment",writer.comment(identities.require(auth,kind),input,key));
    }

    @PostMapping("/action")
    Map<String,Boolean> action(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                               @RequestBody Action input) {
        writer.act(identities.require(auth,kind),input);
        return Map.of("ok",true);
    }

    @GetMapping("/inbox")
    CircleInbox.Inbox inbox(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                            @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="15") int size) {
        return inbox.list(identities.require(auth,kind),page,size);
    }

    @GetMapping("/chat")
    CircleInbox.Chat chat(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                          @RequestParam UUID userId,@RequestParam(defaultValue="1") int page,
                          @RequestParam(defaultValue="15") int size) {
        return inbox.chat(identities.require(auth,kind),userId,page,size);
    }

    @PostMapping("/send")
    Map<String,CircleInbox.Message> send(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                                         @RequestHeader("Idempotency-Key") UUID key,@RequestBody CircleInbox.Send input) {
        return Map.of("message",messenger.send(identities.require(auth,kind),input,key));
    }

    @PostMapping("/read")
    CircleInbox.Counts read(Authentication auth,@RequestHeader(value=IDENTITY,required=false) String kind,
                             @RequestBody CircleInbox.Mark input) {
        return inbox.mark(identities.require(auth,kind),input);
    }
}
