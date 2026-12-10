-- 收货地址地图标点与标签（1.1.0）：地图选点保存的地点简称、WGS84 经纬度和快捷标签（如 家 / 公司 / 学校）。
-- 经纬度成对出现或同时为空；历史地址没有选点时为 NULL。

ALTER TABLE account_address
    ADD COLUMN location_name varchar(60) CHECK (location_name IS NULL OR btrim(location_name) <> ''),
    ADD COLUMN latitude double precision CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    ADD COLUMN longitude double precision CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
    ADD COLUMN tag varchar(12) CHECK (tag IS NULL OR btrim(tag) <> ''),
    ADD CONSTRAINT chk_account_address_coordinates_pair CHECK ((latitude IS NULL) = (longitude IS NULL));
