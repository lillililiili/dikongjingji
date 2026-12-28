package com.lowaltitude.inspection.mall.infrastructure.persistence;

/** 首页只读排序。候选商品、价格和供给数与商城共用查询，行为仅参与排序，永远不能新增候选项。 */
final class MallRecommendationSql {
    private MallRecommendationSql() {}

    // 同一账号重复买同一商品只为热度贡献一次。购物车与有效询价单、收藏与高意向互动同档去重，已购偏好用于同类商品。
    private static final String SIGNALS = """
            WITH purchases AS (
                SELECT line.product_id, orders.buyer_id, max(orders.paid_at) AS last_paid
                FROM trade_order orders
                JOIN trade_order_line line ON line.order_id = orders.id
                WHERE orders.source = 'MALL'
                  AND orders.status IN ('PAID', 'SHIPPED', 'COMPLETED')
                  AND orders.paid_minor &gt; orders.refunded_minor
                  AND (orders.paid_at &gt;= now() - interval '30 days'
                    <if test="accountId != null">
                      OR (orders.buyer_id = #{accountId} AND orders.paid_at &gt;= now() - interval '90 days')
                    </if>
                  )
                GROUP BY line.product_id, orders.buyer_id
            ), popularity AS (
                SELECT product_id, count(*) AS buyers FROM purchases
                WHERE last_paid &gt;= now() - interval '30 days' GROUP BY product_id
            ), signals(product_id, category_points, item_points) AS (
                SELECT NULL::uuid, 0, 0 WHERE false
                <if test="accountId != null">
                    UNION ALL
                    SELECT product_id, 10, -18 FROM purchases WHERE buyer_id = #{accountId}
                    UNION ALL
                    SELECT product_id, 8, 16 FROM (
                        SELECT sku.product_id
                        FROM mall_cart_item cart
                        JOIN mall_offer offer ON offer.id = cart.offer_id AND offer.status = 'ACTIVE'
                        JOIN mall_sku sku ON sku.id = offer.sku_id AND sku.status = 'ACTIVE'
                        JOIN identity_organization merchant ON merchant.id = offer.merchant_id AND NOT merchant.listing_suspended
                        WHERE cart.account_id = #{accountId}
                          AND (offer.stock_quantity IS NULL OR offer.stock_quantity &gt; 0)
                        UNION
                        SELECT inq.product_id
                        FROM mall_inquiry inq
                        WHERE inq.account_id = #{accountId}
                          AND inq.created_at &gt;= now() - interval '90 days'
                          AND (inq.status != 'CLOSED' OR inq.close_reason != 'CUSTOMER')
                          AND EXISTS (
                              SELECT 1
                              FROM mall_inquiry_invitation inv
                              JOIN mall_offer offer ON offer.id = inv.offer_id AND offer.status = 'ACTIVE'
                              JOIN mall_sku sku ON sku.id = offer.sku_id AND sku.status = 'ACTIVE'
                              JOIN identity_organization merchant ON merchant.id = offer.merchant_id AND NOT merchant.listing_suspended
                              WHERE inv.inquiry_id = inq.id
                          )
                    ) cart_or_inquiry
                    UNION ALL
                    SELECT product_id, 6, 14 FROM (
                        SELECT target_id AS product_id FROM favorite_item
                        WHERE account_id = #{accountId} AND target_type = 'PRODUCT' AND removed_at IS NULL
                        <if test="!engaged.isEmpty()">
                          UNION
                          SELECT id AS product_id FROM (VALUES
                          <foreach collection="engaged" item="id" separator=",">
                            (#{id}::uuid)
                          </foreach>
                          ) AS engaged_items(id)
                        </if>
                    ) favorite_or_engaged
                    <if test="!viewed.isEmpty()">
                      UNION ALL VALUES
                      <foreach collection="viewed" item="id" index="position" separator=",">
                        (#{id}, 4, 12 - #{position} / 2)
                      </foreach>
                    </if>
                    <if test="!searched.isEmpty()">
                      UNION ALL VALUES
                      <foreach collection="searched" item="id" index="position" separator=",">
                        (#{id}, 2, 9 - #{position} / 2)
                      </foreach>
                    </if>
                    <if test="!skipped.isEmpty()">
                      UNION ALL VALUES
                      <foreach collection="skipped" item="id" separator=",">
                        (#{id}, 0, -10)
                      </foreach>
                    </if>
                </if>
            ), item_interest AS (
                SELECT product_id, sum(category_points) AS affinity, sum(item_points) AS boost
                FROM signals GROUP BY product_id
            ), category_interest AS (
                SELECT product.category, least(18, sum(i.affinity)) AS boost
                FROM item_interest i JOIN mall_product product ON product.id = i.product_id
                WHERE product.status = 'PUBLISHED'
                GROUP BY product.category
            )
            """;

    // 无人机主营温和优先（+4），资料完整度用主图、简介衡量。热门、新品加分有上限，保留运营排序和稳定 ID 作为并列顺序。
    private static final String CANDIDATES = """
            , candidates AS (
                SELECT p.id AS product_id, p.category, p.name, p.cover_url, p.sale_mode, p.experience_badge,
                       city.from_amount_minor, city.price_unit, city.distinct_price_count, city.seller_count,
                       p.sort_order,
                       CASE WHEN p.category = 'DRONE' THEN 4 ELSE 0 END
                       + CASE WHEN nullif(trim(p.cover_url), '') IS NOT NULL THEN 3 ELSE 0 END
                       + CASE WHEN nullif(trim(p.summary), '') IS NOT NULL THEN 1 ELSE 0 END
                       + CASE WHEN p.created_at &gt;= now() - interval '14 days' THEN 2 ELSE 0 END AS quality,
                       <choose>
                         <when test="!local.isEmpty()">
                           p.id IN <foreach collection="local" item="id" open="(" separator="," close=")">#{id}</foreach>
                         </when>
                         <otherwise>false</otherwise>
                       </choose> AS shown
            """ + MallCatalogMapper.CITY_PRODUCTS + """
            ), scored AS (
                SELECT c.*, c.quality + least(8, 2 * coalesce(h.buyers, 0))
                       + coalesce(i.boost, 0) + coalesce(k.boost, 0) AS score
                FROM candidates c
                LEFT JOIN popularity h ON h.product_id = c.product_id
                LEFT JOIN item_interest i ON i.product_id = c.product_id
                LEFT JOIN category_interest k ON k.category = c.category
            )
            """;

    static final String RANKED_PRODUCTS = """
            <script>
            <bind name="category" value="'ALL'"/>
            <bind name="merchantId" value="null"/>
            """ + SIGNALS + CANDIDATES + """
            SELECT product_id, category, name, cover_url, sale_mode, experience_badge,
                   from_amount_minor, price_unit, distinct_price_count, seller_count
            FROM (
                SELECT scored.*, row_number() OVER (
                  PARTITION BY shown ORDER BY score DESC, sort_order, product_id
                ) AS position_in_group
                FROM scored
            ) ranked
            ORDER BY CASE WHEN NOT shown AND position_in_group &lt;= 4 THEN 0 ELSE 1 END,
                     score DESC, sort_order, product_id
            LIMIT #{limit} OFFSET #{offset}
            </script>
            """;
}
