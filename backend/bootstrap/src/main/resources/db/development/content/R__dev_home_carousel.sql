-- 仅开发环境的首发双城（东营、济南）示例轮播。图片从开发媒体服务读取。
INSERT INTO content_home_slide
(city_code, id, tag, title_first, title_second, description_first, description_second,
 action_label, image_ref, image_alt, tone, target, status, sort_order)
VALUES
('370500', 'robot-inspection', '智能巡检 · 专业服务', '智能机器人巡检', '隐患早发现', '四足巡检机器人与专业设备', '安全高效 · 报告留痕',
 '浏览巡检服务', '/api/v1/dev-media/images/home/hero-world.jpg', '智能巡检机器人作业场景', 'SKY', 'SERVICE', 'PUBLISHED', 5),
('370500', 'study-tour', '周末精选 · 研学报名', '把好奇心', '变成创造力', '具身智能机器人研学体验', '动手编程 · 避障闯关',
 '查看研学 · 去报名', '/api/v1/dev-media/images/home/robot-workshop.jpg', '孩子们在明亮课堂探索智能机器人', 'SUN', 'ACTIVITY', 'PUBLISHED', 10),
('370500', 'contest', '热门精选 · 赛事报名', '机甲少年', '挑战大舞台', '青少年智能机器人编程对抗赛', '东营站 · 8–15 岁',
 '查看赛事 · 去报名', '/api/v1/dev-media/images/home/hero-world.jpg', '人形服务机器人与四足机器狗科技广场', 'SKY', 'ACTIVITY', 'PUBLISHED', 20),
('370500', 'experience', '体验精选 · 先试再选', '先体验', '再决定', '机器人录播演示 · 编程软件试用', '也可预约智能机器人体验馆',
 '探索体验 · 去预约', '/api/v1/dev-media/images/home/hero-world.jpg', '智能机器人互动体验空间', 'MINT', 'EXPERIENCE', 'PUBLISHED', 40),
('370100', 'robot-inspection', '智能巡检 · 专业服务', '智能机器人巡检', '隐患早发现', '四足巡检机器人与专业设备', '安全高效 · 报告留痕',
 '浏览巡检服务', '/api/v1/dev-media/images/home/hero-world.jpg', '智能巡检机器人作业场景', 'SKY', 'SERVICE', 'PUBLISHED', 10),
('370100', 'robot-mall', '机器人精选 · 商城直选', '具身智能装备', '一站式选购', '商用机器人 · 行业配件 · 培训课程', '支持购置、租赁与定制询价',
 '前往商城选购', '/api/v1/dev-media/images/home/robot-workshop.jpg', '智能机器人产品展示', 'SUN', 'MALL', 'PUBLISHED', 20),
('370100', 'experience', '体验精选 · 先试再选', '先体验', '再决定', '机器人录播演示 · 编程软件试用', '也可预约智能机器人体验馆',
 '探索体验 · 去预约', '/api/v1/dev-media/images/home/hero-world.jpg', '智能机器人互动体验空间', 'MINT', 'EXPERIENCE', 'PUBLISHED', 30)
ON CONFLICT (city_code, id) DO UPDATE
SET tag = EXCLUDED.tag,
    title_first = EXCLUDED.title_first,
    title_second = EXCLUDED.title_second,
    description_first = EXCLUDED.description_first,
    description_second = EXCLUDED.description_second,
    action_label = EXCLUDED.action_label,
    image_ref = EXCLUDED.image_ref,
    image_alt = EXCLUDED.image_alt,
    tone = EXCLUDED.tone,
    target = EXCLUDED.target,
    sort_order = EXCLUDED.sort_order
WHERE content_home_slide.version = 0 AND content_home_slide.draft_content IS NULL;
