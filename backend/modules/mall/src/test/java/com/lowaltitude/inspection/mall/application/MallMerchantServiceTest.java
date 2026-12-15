package com.lowaltitude.inspection.mall.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.lowaltitude.inspection.mall.application.MallMerchantPorts.ActivityItem;
import com.lowaltitude.inspection.mall.application.MallMerchantPorts.ContentItem;
import com.lowaltitude.inspection.mall.application.MallMerchantPorts.Slice;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallCatalogMapper;
import com.lowaltitude.inspection.mall.infrastructure.persistence.MallMerchantMapper;
import com.lowaltitude.inspection.ops.common.OpsException;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionOperations;

class MallMerchantServiceTest {

    private static final UUID MERCHANT = UUID.fromString("f2000000-0000-4000-8000-000000000001");
    private static final UUID ARTICLE = UUID.fromString("f3000000-0000-4000-8000-000000000099");
    private static final UUID ACTIVITY = UUID.fromString("a2000000-0000-4000-8000-000000000099");
    private static final String CITY = "370500";
    private static final Instant PUBLISHED_AT = Instant.parse("2026-12-15T02:00:00Z");

    private final MallMerchantMapper mapper = mock(MallMerchantMapper.class);
    private final MallCatalogMapper catalog = mock(MallCatalogMapper.class);
    private Slice<ActivityItem> upcomingActivities = new Slice<>(0, List.of());
    private Slice<ContentItem> publishedContents = new Slice<>(0, List.of());

    private final MallMerchantService service = new MallMerchantService(
            mapper,
            catalog,
            ids -> Set.copyOf(ids),
            (orgId, city, limit) -> upcomingActivities,
            (orgId, city, limit) -> publishedContents,
            TransactionOperations.withoutTransaction(),
            Clock.systemUTC()
    );

    @Test
    void allowsMerchantPageWhenListedOrganizationHasPublishedContentWithoutOffersOrProfile() {
        when(mapper.findListedOrganizationName(MERCHANT)).thenReturn("新入驻预热商家");
        when(mapper.findOfferSpread(MERCHANT)).thenReturn(List.of());
        when(mapper.findProfile(MERCHANT)).thenReturn(null);
        publishedContents = new Slice<>(1, List.of(
                new ContentItem(ARTICLE, "KNOWLEDGE", "新商家未上架商品主页测试", null, true, false, PUBLISHED_AT)));

        MallMerchantPageView view = service.page(MERCHANT, CITY);

        assertThat(view.merchantId()).isEqualTo(MERCHANT);
        assertThat(view.name()).isEqualTo("新入驻预热商家");
        assertThat(view.kind()).isNull();
        assertThat(view.profile()).isNull();
        assertThat(view.productCount()).isZero();
        assertThat(view.contentCount()).isEqualTo(1);
        assertThat(view.contents()).singleElement()
                .extracting(MallMerchantContentView::title)
                .isEqualTo("新商家未上架商品主页测试");
    }

    @Test
    void allowsMerchantPageWhenListedOrganizationHasUpcomingActivityWithoutOffersOrProfile() {
        when(mapper.findListedOrganizationName(MERCHANT)).thenReturn("活动主办商家");
        when(mapper.findOfferSpread(MERCHANT)).thenReturn(List.of());
        when(mapper.findProfile(MERCHANT)).thenReturn(null);
        upcomingActivities = new Slice<>(1, List.of(
                new ActivityItem(ACTIVITY, "周末创客体验营", null, "东营体验馆", PUBLISHED_AT, "FREE", null)));

        MallMerchantPageView view = service.page(MERCHANT, CITY);

        assertThat(view.activityCount()).isEqualTo(1);
        assertThat(view.productCount()).isZero();
    }

    @Test
    void rejectsWhenListedOrganizationHasNoOffersNoProfileNoActivitiesAndNoContents() {
        when(mapper.findListedOrganizationName(MERCHANT)).thenReturn("空白机构");
        when(mapper.findOfferSpread(MERCHANT)).thenReturn(List.of());
        when(mapper.findProfile(MERCHANT)).thenReturn(null);

        assertThatThrownBy(() -> service.page(MERCHANT, CITY))
                .isInstanceOf(OpsException.class)
                .extracting(error -> ((OpsException) error).error())
                .isEqualTo(MallMerchantError.NOT_FOUND);
    }

    @Test
    void rejectsSuspendedOrMissingOrganizationEvenWithPublishedContent() {
        when(mapper.findListedOrganizationName(MERCHANT)).thenReturn(null);
        publishedContents = new Slice<>(1, List.of(
                new ContentItem(ARTICLE, "KNOWLEDGE", "挂起商家图文", null, true, false, PUBLISHED_AT)));

        assertThatThrownBy(() -> service.page(MERCHANT, CITY))
                .isInstanceOf(OpsException.class)
                .extracting(error -> ((OpsException) error).error())
                .isEqualTo(MallMerchantError.NOT_FOUND);
    }
}
