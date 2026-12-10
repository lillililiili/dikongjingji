UPDATE inspection_portal_content
SET subtitle = '智能巡检机器人与专业设备，为您提供安全高效的巡检服务',
    updated_at = now()
WHERE city_code IS NULL
  AND content_type = 'HERO'
  AND item_code = 'DEFAULT'
  AND subtitle = '无人机与智能设备，为您提供安全高效的巡检服务';
