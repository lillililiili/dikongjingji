package com.lowaltitude.inspection.content.application.selection;

import com.lowaltitude.inspection.content.application.NewsSelectionPolicy.Topic;
import com.lowaltitude.inspection.ops.OpsActor;
import com.lowaltitude.inspection.ops.common.OpsException;
import com.lowaltitude.inspection.ops.media.OpsMediaService;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 只接受平台运营图片。未指定时按主题复用自绘封面，正文和检索结果不能指定外链。 */
@Component
@ConditionalOnProperty(prefix = "spring.datasource", name = "url")
public class WebCovers {
    private final JdbcClient db;
    private final OpsMediaService media;
    private final boolean generate;
    private final Map<Topic, String> configured;

    public WebCovers(JdbcClient db, OpsMediaService media,
                     @Value("${content.ai.web.generate-covers:false}") boolean generate,
                     @Value("${content.ai.web.low-altitude-cover:}") String lowAltitude,
                     @Value("${content.ai.web.drone-cover:}") String drone,
                     @Value("${content.ai.web.robot-cover:}") String robot) {
        this.db = db;
        this.media = media;
        this.generate = generate;
        configured = Map.of(Topic.LOW_ALTITUDE, lowAltitude.strip(), Topic.DRONE, drone.strip(), Topic.ROBOT, robot.strip());
    }

    public boolean ready() {
        return generate || configured.values().stream().anyMatch(this::valid);
    }

    public boolean permits(Topic topic, String url) {
        if (topic == null || !valid(url)) return false;
        String manual = configured.get(topic);
        if (valid(manual)) return manual.equals(url);
        return generate && url.equals(cached(topic));
    }

    @Transactional
    public String select(Topic topic, UUID operator) {
        if (topic == null || operator == null) return null;
        String manual = configured.get(topic);
        if (valid(manual)) return manual;
        if (!generate) return null;
        String existing = cached(topic);
        if (valid(existing)) return existing;

        // 多实例首次生成同一主题时串行上传。锁内再查一次，常规复用不加锁。
        db.sql("SELECT pg_advisory_xact_lock(74226, hashtext(?))")
                .param(topic.name()).query((rs, i) -> 1).single();
        existing = cached(topic);
        if (valid(existing)) return existing;

        OpsMediaService.OpsMediaView uploaded;
        try {
            uploaded = media.upload(draw(topic), new OpsActor(operator, "资讯主题封面"));
        } catch (OpsException unavailable) {
            // 让选稿记录标明缺少可用封面。存储失败时不写入缓存，也不能回退到抓取外链。
            return null;
        }
        if (uploaded == null || !valid(uploaded.url())) return null;
        db.sql("""
                INSERT INTO content_news_web_cover(topic, url) VALUES (?, ?)
                ON CONFLICT (topic) DO UPDATE SET url = excluded.url
                """).params(topic.name(), uploaded.url()).update();
        return uploaded.url();
    }

    private String cached(Topic topic) {
        return db.sql("SELECT url FROM content_news_web_cover WHERE topic = ?")
                .param(topic.name()).query(String.class).optional().orElse(null);
    }

    private boolean valid(String url) {
        return url != null && !url.isBlank() && url.length() <= 500 && media.isUploadedUrl(url, false);
    }

    /** 16:9 矢量插画，无需字体和图形桌面。 */
    static byte[] draw(Topic topic) {
        var image = new BufferedImage(1280, 720, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
            switch (topic) {
                case LOW_ALTITUDE -> city(g);
                case DRONE -> drone(g);
                case ROBOT -> robot(g);
            }
        } finally {
            g.dispose();
        }
        var bytes = new ByteArrayOutputStream();
        try (var stream = new MemoryCacheImageOutputStream(bytes)) {
            if (!ImageIO.write(image, "png", stream)) throw new IllegalStateException("No PNG encoder");
        } catch (IOException failure) {
            throw new IllegalStateException("Cannot render news cover", failure);
        }
        return bytes.toByteArray();
    }

    private static void sky(Graphics2D g, int top, int horizon, int height) {
        g.setPaint(new GradientPaint(0, 0, new Color(top), 0, height, new Color(horizon)));
        g.fillRect(0, 0, 1280, 720);
    }

    private static Path2D shape(int... xy) {
        var path = new Path2D.Float();
        path.moveTo(xy[0], xy[1]);
        for (int i = 2; i < xy.length; i += 2) path.lineTo(xy[i], xy[i + 1]);
        return path;
    }

    private static void poly(Graphics2D g, int color, int... xy) {
        g.setColor(new Color(color));
        g.fill(shape(xy));
    }

    private static void line(Graphics2D g, int color, int width, int... xy) {
        g.setColor(new Color(color));
        g.setStroke(new BasicStroke(width, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        g.draw(shape(xy));
    }

    private static void oval(Graphics2D g, int color, int x, int y, int rx, int ry) {
        g.setColor(new Color(color));
        g.fillOval(x - rx, y - ry, 2 * rx, 2 * ry);
    }

    private static void city(Graphics2D g) {
        sky(g, 0x48b5c8, 0xffe5ae, 435);
        oval(g, 0xfff2bf, 879, 268, 150, 150);
        for (int[] c : new int[][]{{38,145,223},{186,124,251},{932,188,1161},{1011,173,1102}}) {
            line(g, 0xf9f2d5, 7, c[0],c[1], c[2],c[1]);
        }
        poly(g, 0x93bec0, 0,242, 124,322, 228,277, 402,391, 619,300, 755,377, 859,340,
                935,369, 1142,249, 1280,307, 1280,720, 0,720);
        poly(g, 0x559ca7, 0,365, 200,338, 438,422, 640,371, 797,423, 1162,329, 1280,366, 1280,720, 0,720);
        for (int i = 0; i < 31; i++) {
            int h = 30 + i * 83 % 102;
            g.setColor(new Color(0x357987));
            g.fillRect(i * 43, 472-h, 39, h);
        }
        poly(g, 0x64bfbd, 0,465, 1280,465, 1280,720, 0,720);
        for (int i = 0; i < 16; i++) {
            int y = 469 + i * i;
            line(g, 0xffdf9d, 3+i/3, 820-i*19+i*31%45,y, 946+i*3,y);
        }
        poly(g, 0x195267, 0,493, 335,467, 568,494, 691,525, 553,558, 122,608, 0,610);
        poly(g, 0x0c4057, 0,613, 354,571, 577,615, 891,527, 1280,485, 1280,720, 0,720);
        for (int[] tower : new int[][]{{35,306,84},{139,231,62},{243,380,84},{365,343,42},{460,409,34},
                {1010,390,74},{1131,280,106},{1206,359,86},{760,532,96},{965,472,117},{107,476,131}}) {
            int x = tower[0], y = tower[1], w = tower[2], bottom = y < 430 ? 505 : 755;
            poly(g, 0x123e53, x,y, x+w,y-14, x+w,bottom, x,bottom);
            poly(g, 0xeca370, x+w,y-14, x+w+w/3,y, x+w+w/3,bottom, x+w,bottom);
            for (int j = y+15; j < bottom; j += 17) line(g, 0x388497, 4, x+6,j, x+w-6,j-10);
        }
        g.setColor(new Color(0xfff8d6));
        g.setStroke(new BasicStroke(4, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND, 1, new float[]{12,12}, 0));
        var trail = new Path2D.Double();
        trail.moveTo(-20,410);
        trail.curveTo(525,86, 679,527, 271,474);
        trail.curveTo(133,448, 328,303, 647,199);
        g.draw(trail);
        // 掠过城市的轻型飞机。
        g.translate(638,194);
        g.rotate(-0.27);
        poly(g, 0x124760, -129,-5, -168,-76, -134,-74, -63,-14, 37,-16, -50,-130,
                -8,-135, 132,-17, 180,-10, 214,5, 170,19, 82,18, -32,125, -71,122, -7,18, -122,7);
        poly(g, 0xff7138, -144,-36, -168,-76, -134,-74, -94,-38);
        poly(g, 0xf9ffef, -100,-7, 154,-18, 195,-4, 189,4, -32,7);
        poly(g, 0x175569, 142,-14, 162,-15, 182,-6, 139,-6);
    }

    private static void drone(Graphics2D g) {
        sky(g, 0x091735, 0x03649a, 780);
        for (int x = 0; x < 1280; x += 40) {
            for (int y = 0; y < 720; y += 40) oval(g, 0x22608a, x,y,1,1);
        }
        g.translate(640,351);
        g.setColor(new Color(0x287aaa));
        for (int r : new int[]{263,300,416,430}) g.drawOval(-r,-r,r*2,r*2);
        for (int i = 0; i < 72; i++) {
            line(g, 0x57b9d6, 2, 280,0, i%6 == 0 ? 300 : 289,0);
            g.rotate(Math.PI/36);
        }
        g.rotate(-0.16);
        for (int side : new int[]{1,-1}) {
            g.scale(side,1);
            line(g, 0x102c4f, 25, 125,31, 191,180, 142,203);
            line(g, 0xa2d7ec, 9, 125,26, 184,176);
            line(g, 0x102c4f, 18, 86,205, 218,205);
            arm(g, 285,-124);
            arm(g, 369,92);
        }
        g.scale(-1,1);
        poly(g, 0x376485, -145,-29, -82,-110, 83,-110, 145,-29, 115,63, 67,88, -67,88, -115,63);
        poly(g, 0xb5e5f6, -170,-25, -82,-110, 83,-110, 170,-25, 122,36, -122,36);
        poly(g, 0xf4fcfe, -170,-25, -82,-110, 83,-110, 170,-25, 82,-47, -84,-47);
        line(g, 0x12415e, 26, -119,3, 119,3);
        for (int side : new int[]{-1,1}) {
            oval(g, 0x38fdf2, side*110,2,8,8);
            line(g, 0x335874, 15, side*71,60, side*68,135, side*47,135);
        }
        g.setColor(new Color(0x0e223d));
        g.fillRoundRect(-58,71,116,100,35,35);
        oval(g, 0x508aac, 0,121,49,49);
        oval(g, 0x021830, 0,121,42,42);
        oval(g, 0x1d587e, 0,121,30,30);
        oval(g, 0x0e2c4c, 0,121,21,21);
        oval(g, 0x8ef9ff, -9,109,8,8);
    }

    private static void arm(Graphics2D g, int x, int y) {
        line(g, 0x163451, 43, 53,-6, x,y);
        line(g, 0x95cae0, 28, 53,-12, x,y-9);
        line(g, 0xeffeff, 8, 83,-15, x,y-17);
        line(g, 0x163452, 56, x,y+9, x,y-40);
        line(g, 0xff7841, 11, x-25,y-37, x+25,y-37);
        g.setColor(new Color(0xa6f7ff));
        g.setStroke(new BasicStroke(2));
        g.drawOval(x-180,y-91,360,50);
        g.setColor(new Color(105,205,255,60));
        g.fillOval(x-180,y-91,360,50);
        poly(g, 0xecffff, x-172,y-74, x-91,y-78, x+172,y-59, x+91,y-54);
        oval(g, 0xff7841, x,y-66,25,12);
    }

    private static void robot(Graphics2D g) {
        sky(g, 0xffd595, 0xffedc9, 500);
        for (int x = -100; x < 1280; x += 200) {
            poly(g, 0xfff2d9, x,66, x+172,66, x+172,366, x,366);
            poly(g, 0xf8deb1, x,285, x+149,199, x+149,400, x,400);
            line(g, 0xffe7bf, 9, x+86,66, x+86,394);
        }
        for (int x = -40; x < 1280; x += 120) {
            line(g, 0xf0b875, 7, x,555, x,374, x+120,374);
        }
        poly(g, 0xe5a064, 0,510, 1280,510, 1280,720, 0,720);
        for (int x = -1890; x <= 3200; x += 294) line(g, 0xf4bc7e, 2, 640,395, x,720);
        oval(g, 0xc58353, 434,630,325,39);
        // 机械臂的底座、动力线、连杆和末端夹具。
        line(g, 0x144454, 21, 366,555, 252,456, 251,293, 372,164, 425,186);
        line(g, 0x144454, 19, 445,127, 577,53, 843,133, 873,234);
        line(g, 0x093447, 126, 359,523, 490,184);
        line(g, 0x0d8385, 97, 349,521, 481,179);
        line(g, 0x5cc7b2, 17, 361,397, 430,216);
        line(g, 0x0a384a, 105, 485,156, 826,267);
        line(g, 0x128d8d, 89, 485,145, 821,253);
        line(g, 0x58cbb9, 13, 538,135, 767,210);
        joint(g, 359,515,105);
        joint(g, 480,157,87);
        poly(g, 0x0f4052, 227,618, 269,539, 456,539, 502,618);
        line(g, 0x156a76, 33, 221,619, 505,619);
        line(g, 0xffc361, 8, 301,576, 414,576);
        line(g, 0x114155, 70, 826,267, 826,363);
        joint(g, 826,258,69);
        line(g, 0x0a3446, 31, 755,477, 724,451, 724,375, 928,375, 928,451, 897,477);
        line(g, 0x2b9d99, 34, 766,366, 887,366);
        poly(g, 0xff773a, 762,419, 890,419, 890,535, 762,535);
        poly(g, 0xc64a2b, 855,419, 890,419, 890,535, 855,535);
        poly(g, 0xffda88, 793,419, 820,419, 820,462, 805,453, 793,462);
        line(g, 0x17394b, 37, 782,668, 782,608, 1213,608, 1213,668);
        line(g, 0x37717a, 72, 722,594, 1320,594);
        for (int x = 724; x < 1290; x += 63) {
            oval(g, 0x133d4b, x,594,24,24);
            oval(g, 0x88c7b6, x,594,11,11);
        }
    }

    private static void joint(Graphics2D g, int x, int y, int radius) {
        oval(g, 0x0b3649, x,y,radius,radius);
        oval(g, 0x208384, x,y,radius-9,radius-9);
        oval(g, 0x155569, x,y,radius-23,radius-23);
        oval(g, 0xfdeabe, x,y,radius-31,radius-31);
        oval(g, 0xec7437, x,y,radius/4,radius/4);
    }
}
