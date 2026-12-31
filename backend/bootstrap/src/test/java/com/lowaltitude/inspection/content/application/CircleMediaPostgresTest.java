package com.lowaltitude.inspection.content.application;

import static com.lowaltitude.inspection.content.application.CircleIdentityFixture.*;
import static org.assertj.core.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaConfiguration;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import com.lowaltitude.inspection.ops.media.OpsMediaStore;
import com.lowaltitude.inspection.ops.media.VideoPreparations;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.test.util.ReflectionTestUtils;

@EnabledIfEnvironmentVariable(named = "INSPECTION_E2E_JDBC_URL",
        matches = "jdbc:postgresql://127\\.0\\.0\\.1:15438/inspection_e2e_[a-z0-9_]+")
class CircleMediaPostgresTest {
    @Test
    void switchedPersonalAccountDuringEncodingDoesNotReceiveOriginalUpload() throws Exception {
        var source = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(16, 16, BufferedImage.TYPE_INT_RGB), "png", source);
        isolated(db -> {
            var identities = new CircleSession(new CircleIdentity(db), null, new MockHttpServletRequest());
            var controller = new CircleMediaController(identities, new CircleMedia(db), null, null);
            var first = account(db, false);
            var second = account(db, false);
            var session = new TestingAuthenticationToken(first, null, "ROLE_TEST") {
                boolean switched;
                @Override public Object getPrincipal() { return switched ? second : first; }
            };
            var image = new MockMultipartFile("file", source.toByteArray()) {
                @Override public InputStream getInputStream() throws IOException {
                    session.switched = true;
                    return super.getInputStream();
                }
            };
            assertThatThrownBy(() -> controller.upload(session, "CUSTOMER", image, false, false))
                    .isInstanceOf(ContentException.class);
            assertThat(session.switched).isTrue();
            assertThat(db.queryForObject("SELECT count(*) FROM circle_media", Integer.class)).isZero();
        });
    }

    @Test
    void privateFilesStayBoundToParticipantsAndOnlyTheReportedPictureIsReviewable() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var files = new CircleMedia(db, true);
            var paused = new CircleMedia(db);
            var sender = ids.require(auth(account(db, true)), "PILOT");
            var recipient = ids.require(auth(account(db, false)), "CUSTOMER");
            var other = ids.require(auth(account(db, false)), "CUSTOMER");
            UUID from = profile(db, sender.accountId(), true), to = profile(db, recipient.accountId(), false);
            assertThatThrownBy(() -> paused.store(sender, new byte[]{1}, false, true)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(() -> files.store(sender, new byte[]{1}, true, true)).isInstanceOf(IllegalArgumentException.class);
            String photo = files.store(sender, new byte[]{2, 3}, false, true);
            String second = files.store(sender, new byte[]{4}, false, true);
            String normal = files.store(sender, new byte[]{5}, false);
            UUID id = UUID.fromString(photo.substring(CircleMedia.PATH.length()));
            files.checkPrivate(sender, photo);
            assertThatThrownBy(() -> files.checkPrivate(sender, normal)).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> files.checkPrivate(recipient, photo)).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> files.check(sender, List.of(photo))).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> files.read(recipient, id, null)).isInstanceOf(ContentNotFoundException.class);
            UUID message = UUID.randomUUID();
            db.update("""
                    INSERT INTO circle_message(id,sender_id,recipient_id,image,request_id)
                    VALUES (?,?,?,?,gen_random_uuid()),(gen_random_uuid(),?,?,?,gen_random_uuid())
                    """, message, from, to, photo, from, to, second);
            assertThat(files.read(recipient, id, "bytes=1-").data()).containsExactly(3);
            assertThat(files.read(sender, id, null).data()).containsExactly(2, 3);
            assertThatThrownBy(() -> files.read(other, id, null)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(() -> files.read(null, id, null)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(() -> paused.read(recipient, id, null)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(() -> files.review(id, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("INSERT INTO circle_edge(owner_id,target_id,kind) VALUES (?,?,'BLOCK')", to, from);
            assertThatThrownBy(() -> files.read(recipient, id, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("""
                    INSERT INTO circle_report(id,reporter_id,target_id,target_type,message_id,excerpt,reason,evidence_image)
                    VALUES (gen_random_uuid(),?,?,'MESSAGE',?,'图片','举报',?)
                    """, to, from, message, photo);
            assertThat(files.review(id, null).data()).containsExactly(2, 3);
            UUID another = UUID.fromString(second.substring(CircleMedia.PATH.length()));
            assertThatThrownBy(() -> files.review(another, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_report SET status='CLOSED'");
            assertThatThrownBy(() -> files.review(id, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("DELETE FROM circle_edge WHERE kind='BLOCK'");
            db.update("UPDATE identity_provider_pilot SET removed_at=now()");
            assertThatThrownBy(() -> files.read(recipient, id, null)).isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void singleRangesStreamOnlyAuthorizedBytesIncludingOpenAndSuffixRanges() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var files = new CircleMedia(db);
            var controller = new CircleMediaController(new CircleSession(ids, null, new MockHttpServletRequest()),
                    files, null, null);
            var owner = auth(account(db, true));
            var actor = ids.require(owner, "PILOT");
            var data = new byte[2 * 1024 * 1024 + 17];
            new java.util.Random(1234).nextBytes(data);
            UUID id = UUID.fromString(files.store(actor, data, true).substring(CircleMedia.PATH.length()));
            assertThat(files.read(actor, id, "bytes=0-").data().length).isEqualTo(1024 * 1024);
            int last = data.length - 1;
            try {
                for (String range : List.of("bytes=10-12", "bytes=10-", "bytes=-7", "bytes=9-9999999999", "bytes=-9999999999")) {
                    var response = controller.get(owner, "PILOT", id, range);
                    assertThat(response.getStatusCode().value()).isEqualTo(206);
                    int start = range.startsWith("bytes=10") ? 10 : range.equals("bytes=-7") ? last - 6
                            : range.startsWith("bytes=9") ? 9 : 0;
                    int end = range.equals("bytes=10-12") ? 12 : last;
                    assertThat(response.getHeaders().getFirst("Content-Range"))
                            .isEqualTo("bytes " + start + "-" + end + "/" + data.length);
                    assertThat(response.getHeaders().getContentLength()).isEqualTo(end - start + 1);
                    var out = new ByteArrayOutputStream();
                    response.getBody().writeTo(out);
                    assertThat(out.toByteArray()).isEqualTo(java.util.Arrays.copyOfRange(data, start, end + 1));
                }
                var full = controller.get(owner, "PILOT", id, null);
                assertThat(full.getStatusCode().value()).isEqualTo(200);
                assertThat(full.getHeaders().getFirst("Accept-Ranges")).isEqualTo("bytes");
                var out = new ByteArrayOutputStream();
                full.getBody().writeTo(out);
                assertThat(out.toByteArray()).isEqualTo(data);
            } catch (IOException io) {
                throw new UncheckedIOException(io);
            }
            for (String range : List.of("bytes=" + data.length + "-", "bytes=2-1", "bytes=-", "bytes=-0",
                    "bytes=0-1,2-3", "bits=0-2", "bytes=abc", "bytes=99000000000-")) {
                var denied = controller.get(owner, "PILOT", id, range);
                assertThat(denied.getStatusCode().value()).isEqualTo(416);
                assertThat(denied.getHeaders().getFirst("Content-Range")).isEqualTo("bytes */" + data.length);
                assertThat(denied.getBody()).isNull();
                assertThatThrownBy(() -> controller.get(owner, "CUSTOMER", id, range))
                        .isInstanceOf(ContentNotFoundException.class);
            }
            assertThatThrownBy(() -> controller.get(null, null, id, "bytes=0-3"))
                    .isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void imageReencodedAndBoundToOneIdentityOnly() throws Exception {
        var source = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(48, 24, BufferedImage.TYPE_INT_RGB), "png", source);
        source.write("not part of image".getBytes());
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var files = new CircleMedia(db);
            var controller = new CircleMediaController(new CircleSession(ids, null, new MockHttpServletRequest()),
                    files, null, null);
            var owner = auth(account(db, true));
            var work = ids.require(owner, "PILOT");
            var personal = ids.require(owner, "CUSTOMER");
            String url;
            try {
                var upload = controller.upload(owner, "PILOT", new MockMultipartFile("file", source.toByteArray()), false, false);
                assertThat(upload.getStatusCode().value()).isEqualTo(201);
                url = upload.getBody().url();
            } catch (IOException io) {
                throw new UncheckedIOException(io);
            }
            UUID asset = UUID.fromString(url.substring(CircleMedia.PATH.length()));
            var own = controller.get(owner, "PILOT", asset, null);
            assertThat(own.getHeaders().getCacheControl()).contains("no-store");
            assertThat(own.getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_JPEG);
            assertThat(files.read(work, asset, null).data()).startsWith((byte) 0xff, (byte) 0xd8).endsWith((byte) 0xff, (byte) 0xd9);
            assertThatThrownBy(() -> controller.get(owner, null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            assertThatThrownBy(() -> files.review(asset, null)).isInstanceOf(ContentNotFoundException.class);
            files.check(work, List.of(url));
            assertThatThrownBy(() -> files.checkVideo(work, url)).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> files.check(personal, List.of(url))).isInstanceOf(IllegalArgumentException.class);
            for (String other : List.of("https://example.invalid" + url, url + "?preview=1", url + "/..", "data:foo")) {
                assertThatThrownBy(() -> files.check(work, List.of(other))).isInstanceOf(IllegalArgumentException.class);
            }
            assertThatThrownBy(() -> controller.upload(owner, "PILOT",
                    new MockMultipartFile("file", "fake.png", "image/png", new byte[]{1}), false, false))
                    .isInstanceOf(IllegalArgumentException.class);
        });
    }

    @Test
    void visibilityFollowsReviewExpiryCityCategoryBlockingAndAuthorStatus() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var files = new CircleMedia(db);
            var author = ids.require(auth(account(db, true)), "PILOT");
            var reader = ids.require(auth(account(db, false)), "CUSTOMER");
            UUID owner = profile(db, author.accountId(), true);
            UUID viewer = profile(db, reader.accountId(), false);
            String url = files.store(author, new byte[]{7}, false);
            UUID asset = UUID.fromString(url.substring(CircleMedia.PATH.length()));
            db.update("""
                    INSERT INTO circle_post(id,owner_id,category,city_code,title,body,images)
                    VALUES (?,?,'TECH','370100','测试标题','测试正文',ARRAY[?])
                    """, UUID.randomUUID(), owner, url);
            assertThat(files.review(asset, null).data()).containsExactly(7);
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_post SET status='PUBLISHED'");
            assertThat(files.read(null, asset, null).data()).containsExactly(7);
            assertThat(files.read(reader, asset, null).data()).containsExactly(7);
            db.update("INSERT INTO circle_edge(owner_id,target_id,kind) VALUES (?,?,'BLOCK')", owner, viewer);
            assertThatThrownBy(() -> files.read(reader, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_category SET enabled=false WHERE code='TECH'");
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_category SET enabled=true");
            db.update("UPDATE platform_city SET service_status='CLOSED'");
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_post SET city_code='ALL'");
            assertThat(files.read(null, asset, null).data()).containsExactly(7);
            db.update("UPDATE platform_city SET service_status='OPEN'");
            db.update("UPDATE circle_post SET expires_at=now()-interval '1 second'");
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_post SET expires_at=null,status='HIDDEN'");
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_profile SET works=ARRAY[?] WHERE id=?", url, owner);
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
            db.update("UPDATE circle_profile SET public_confirmed=true WHERE id=?", owner);
            assertThat(files.read(null, asset, null).data()).containsExactly(7);
            db.update("UPDATE identity_provider_pilot SET removed_at=now()");
            assertThatThrownBy(() -> files.read(null, asset, null)).isInstanceOf(ContentNotFoundException.class);
        });
    }

    @Test
    void quotaAndBanDoNotSpillAcrossIdentities() {
        isolated(db -> {
            var ids = new CircleIdentity(db);
            var files = new CircleMedia(db);
            var owner = auth(account(db, true));
            var pilot = ids.require(owner, "PILOT");
            var person = ids.require(owner, "CUSTOMER");
            UUID profile = profile(db, pilot.accountId(), true);
            db.update("UPDATE circle_profile SET banned=true WHERE id=?", profile);
            assertThatThrownBy(() -> files.checkQuota(pilot, 12)).isInstanceOf(ContentException.class);
            files.checkQuota(person, 12);
            db.update("UPDATE circle_profile SET banned=false");
            assertThatThrownBy(() -> files.checkQuota(pilot, 201L * 1024 * 1024)).isInstanceOf(OpsException.class);
            db.update("""
                    INSERT INTO circle_media(id,account_id,is_pilot,data)
                    SELECT gen_random_uuid(),?,true,'a'::bytea FROM generate_series(1,30)
                    """, pilot.accountId());
            assertThatThrownBy(() -> files.store(pilot, new byte[]{7}, false)).isInstanceOf(OpsException.class);
            files.checkQuota(person, 12);
        });
    }

    @Test
    void realMp4PreviewIsPrivateAndCannotServeAsProfileImage(@TempDir Path directory) throws Exception {
        assumeTrue(installed("ffmpeg") && installed("ffprobe"));
        Path source = directory.resolve("input.mp4");
        var process = new ProcessBuilder("ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                "color=c=blue:size=192x108:rate=10:duration=3", "-c:v", "libx264", source.toString()).start();
        try {
            assertThat(process.waitFor(30, TimeUnit.SECONDS)).isTrue();
            assertThat(process.exitValue()).isZero();
        } finally {
            process.destroyForcibly();
        }
        byte[] original = Files.readAllBytes(source);
        var configuration = new OpsMediaConfiguration();
        Object processor = ReflectionTestUtils.invokeMethod(configuration, "ffmpegVideoProcessor", "ffmpeg", "ffprobe");
        var privateOnly = new OpsMediaService(new OpsMediaStore.Unavailable());
        try (VideoPreparations videos = ReflectionTestUtils.invokeMethod(configuration, "videoPreparations", privateOnly, processor)) {
            isolated(db -> {
                var ids = new CircleIdentity(db);
                var files = new CircleMedia(db);
                var controller = new CircleMediaController(new CircleSession(ids, null, new MockHttpServletRequest()),
                        files, videos, null);
                var owner = auth(account(db, false));
                var person = ids.require(owner, null);
                try {
                    var upload = controller.upload(owner, null,
                            new MockMultipartFile("file", "video.mp4", "video/mp4", original), true, false);
                    String url = upload.getBody().url();
                    files.checkVideo(person, url);
                    assertThatThrownBy(() -> files.check(person, List.of(url))).isInstanceOf(IllegalArgumentException.class);
                    UUID id = UUID.fromString(url.substring(CircleMedia.PATH.length()));
                    assertThat(files.read(person, id, null).type()).isEqualTo("video/mp4");
                    assertThat(files.read(person, id, null).data()).isNotEmpty();
                    assertThatThrownBy(() -> files.read(null, id, null)).isInstanceOf(ContentNotFoundException.class);
                    assertThat((java.util.Map<?,?>) ReflectionTestUtils.getField(videos, "jobs")).isEmpty();
                } catch (IOException io) {
                    throw new UncheckedIOException(io);
                }
            });
        }
    }

    private static boolean installed(String command) throws InterruptedException {
        try {
            var process = new ProcessBuilder(command, "-version").redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            return process.waitFor(10, TimeUnit.SECONDS) && process.exitValue() == 0;
        } catch (IOException absent) {
            return false;
        }
    }
}
