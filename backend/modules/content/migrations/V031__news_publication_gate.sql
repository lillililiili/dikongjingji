-- 旧记录无法判定当时是否为试跑。保留原稿、状态、回执和已发布文章，不对待办补发许可。
ALTER TABLE content_news_query ADD COLUMN publish_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE content_news_selection ADD COLUMN publish_allowed boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN content_news_query.publish_allowed IS '检索入队时允许自动发布，后续仍需核对当前开关';
COMMENT ON COLUMN content_news_selection.publish_allowed IS '继承检索或供稿入队时的发布许可，试跑及存量待办不可升级';
