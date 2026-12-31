-- Read via psql -X -qAt -v ON_ERROR_STOP=1. No account fields, user videos or transaction details.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH inventory(section, id, title, subtype, cities, owners, state, sample, linked, updated) AS (
  SELECT 'products', p.id, p.name, p.category || '/' || p.sale_mode,
      ARRAY(SELECT DISTINCT coalesce(o.city_code, '*') FROM mall_offer o JOIN mall_sku s ON o.sku_id=s.id WHERE s.product_id=p.id),
      ARRAY(SELECT DISTINCT o.merchant_id::text FROM mall_offer o JOIN mall_sku s ON o.sku_id=s.id WHERE s.product_id=p.id),
      p.status, false, EXISTS (SELECT 1 FROM trade_order_line l WHERE l.product_id=p.id), p.updated_at
    FROM mall_product p WHERE p.status <> 'DELETED'
  UNION ALL
  SELECT CASE WHEN a.kind='VIDEO' THEN 'videos' ELSE 'articles' END, a.id, a.title, a.kind,
      ARRAY[coalesce(a.city_code, '*')::text], ARRAY[coalesce(a.author_org_id::text, a.author_kind || '/' || a.author_name)],
      a.status, a.sample, NULL, a.updated_at
    FROM content_article a WHERE a.deleted_at IS NULL AND a.author_kind <> 'USER' AND a.kind IN ('VIDEO','KNOWLEDGE')
  UNION ALL
  SELECT 'activities', a.id, a.title, a.type, ARRAY[a.city_code::text], ARRAY[a.organizer_id::text],
      a.status, false, EXISTS (SELECT 1 FROM activity_enrollment e WHERE e.activity_id=a.id), a.updated_at
    FROM activity a WHERE a.status <> 'DELETED'
  UNION ALL
  SELECT 'venues', v.id, v.name, '', ARRAY[v.city_code::text], ARRAY[v.operator_id::text],
      v.status, false, EXISTS (SELECT 1 FROM venue_booking b WHERE b.venue_id=v.id), v.updated_at
    FROM venue v WHERE v.status <> 'DELETED'
  UNION ALL
  SELECT 'inspections', i.id, i.title, '', ARRAY(SELECT city_code::text FROM inspection_service_city c WHERE c.service_id=i.id AND c.status='ACTIVE'),
      ARRAY[i.provider_id::text], i.status, false, EXISTS (SELECT 1 FROM inspection_reservation r WHERE r.service_id=i.id), i.updated_at
    FROM inspection_service i WHERE i.status <> 'DELETED'
  UNION ALL
  SELECT 'services', s.id, s.title, s.type, ARRAY(SELECT city_code::text FROM pro_service_city c WHERE c.service_id=s.id AND c.status='ACTIVE'),
      ARRAY[s.provider_id::text], s.status, s.sample, NULL, s.updated_at
    FROM pro_service s WHERE s.status <> 'DELETED'
  UNION ALL
  SELECT 'courses', c.id, c.title, c.topic, ARRAY['*'], ARRAY[c.organization_id::text], c.status, false,
      EXISTS (SELECT 1 FROM course_enrollment e WHERE e.course_id=c.id), c.updated_at
    FROM course c WHERE c.deleted_at IS NULL
)
SELECT json_build_object('version',1,'rows',coalesce(json_agg(inventory ORDER BY section,id),'[]'::json))
FROM inventory;
COMMIT;
