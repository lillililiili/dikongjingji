package com.lowaltitude.inspection.bootstrap.api;

import java.util.UUID;

import com.lowaltitude.inspection.account.application.AddressLimitException;
import com.lowaltitude.inspection.account.application.AddressNotFoundException;
import com.lowaltitude.inspection.activity.application.ActivityCheckinException;
import com.lowaltitude.inspection.activity.application.ActivityEnrollmentException;
import com.lowaltitude.inspection.activity.application.ActivityNotFoundException;
import com.lowaltitude.inspection.demand.application.DemandException;
import com.lowaltitude.inspection.application.reservation.FileAccessDeniedException;
import com.lowaltitude.inspection.experience.application.ExperienceRecordException;
import com.lowaltitude.inspection.experience.application.VenueBookingException;
import com.lowaltitude.inspection.experience.application.VenueCheckinException;
import com.lowaltitude.inspection.checkin.application.CheckinRejectedException;
import com.lowaltitude.inspection.experience.application.VenueNotFoundException;
import com.lowaltitude.inspection.mall.application.MallCartException;
import com.lowaltitude.inspection.trade.application.TradeException;
import com.lowaltitude.inspection.mall.application.MallInquiryException;
import com.lowaltitude.inspection.mall.application.MallImageSearchController;
import com.lowaltitude.inspection.mall.application.MallImageSearchService;
import com.lowaltitude.inspection.mall.application.MallProductNotFoundException;
import com.lowaltitude.inspection.notification.application.NotificationNotFoundException;
import com.lowaltitude.inspection.proservice.application.ProServiceNotFoundException;
import com.lowaltitude.inspection.content.application.ContentException;
import com.lowaltitude.inspection.content.application.ContentNotFoundException;
import com.lowaltitude.inspection.rental.application.RentalException;
import com.lowaltitude.inspection.serviceorder.application.ServiceOrderException;
import com.lowaltitude.inspection.support.application.SupportException;
import com.lowaltitude.inspection.favorite.application.FavoriteException;
import com.lowaltitude.inspection.application.city.CityOperationException;
import com.lowaltitude.inspection.identity.application.OnboardingException;
import com.lowaltitude.inspection.course.application.CourseException;
import com.lowaltitude.inspection.application.reservation.FileCountExceededException;
import com.lowaltitude.inspection.application.reservation.FileTooLargeException;
import com.lowaltitude.inspection.application.reservation.FileTypeUnsupportedException;
import com.lowaltitude.inspection.application.reservation.FileUploadConflictException;
import com.lowaltitude.inspection.application.reservation.FileUploadValidationException;
import com.lowaltitude.inspection.application.reservation.IdempotencyConflictException;
import com.lowaltitude.inspection.application.reservation.InspectionCatalogCityNotEnabledException;
import com.lowaltitude.inspection.application.reservation.InspectionPortalConfigUnavailableException;
import com.lowaltitude.inspection.application.reservation.InspectionServiceNotFoundException;
import com.lowaltitude.inspection.application.reservation.ReservationAccessDeniedException;
import com.lowaltitude.inspection.application.reservation.PublishedReservationAgreements;
import com.lowaltitude.inspection.application.reservation.ReservationCancellationNotAllowedException;
import com.lowaltitude.inspection.application.reservation.ReservationNotFoundException;
import com.lowaltitude.inspection.application.reservation.ReservationValidationException;
import com.lowaltitude.inspection.application.reservation.ReservationVersionConflictException;
import com.lowaltitude.inspection.application.reservation.TimeSlotFullException;
import com.lowaltitude.inspection.application.reservation.TimeSlotTooSoonException;
import com.lowaltitude.inspection.application.serviceflow.DeliveryPointCountMismatchException;
import com.lowaltitude.inspection.application.serviceflow.PlanFlowException;
import com.lowaltitude.inspection.infrastructure.storage.ObjectStorageException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger LOGGER =
            LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler({AccessDeniedException.class, ReservationAccessDeniedException.class})
    public ResponseEntity<ApiError> handleAccessDenied(
            RuntimeException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(new ApiError("COMMON_FORBIDDEN", "无权限访问", traceId(request)));
    }

    @ExceptionHandler(FileAccessDeniedException.class)
    public ResponseEntity<ApiError> handleFileAccessDenied(
            FileAccessDeniedException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(new ApiError("COMMON_FORBIDDEN", "无权限访问", traceId(request)));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiError> handleIllegalArgument(
            IllegalArgumentException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ApiError("COMMON_INVALID_ARGUMENT", "请求参数无效", traceId(request)));
    }

    @ExceptionHandler({
            HttpMessageNotReadableException.class,
            MissingRequestHeaderException.class,
            MissingServletRequestParameterException.class,
            MethodArgumentTypeMismatchException.class
    })
    public ResponseEntity<ApiError> handleUnreadableRequest(
            Exception exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ApiError("COMMON_INVALID_ARGUMENT", "请求参数无效", traceId(request)));
    }

    @ExceptionHandler(ReservationValidationException.class)
    public ResponseEntity<ApiError> handleReservationValidation(
            ReservationValidationException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.unprocessableEntity()
                .body(new ApiError("COMMON_INVALID_ARGUMENT", "预约信息无效", traceId(request)));
    }

    @ExceptionHandler(PublishedReservationAgreements.Unavailable.class)
    public ResponseEntity<ApiError> handleMissingBookingAgreements(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new ApiError("INS_AGREEMENTS_UNAVAILABLE", "平台协议尚未完整发布，请稍后再试", traceId(request)));
    }

    @ExceptionHandler(PublishedReservationAgreements.Required.class)
    public ResponseEntity<ApiError> handleAccountConsentRequired(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError("ACCOUNT_AGREEMENTS_REQUIRED", "请先确认本账号的用户协议和隐私政策", traceId(request)));
    }

    @ExceptionHandler(PublishedReservationAgreements.Changed.class)
    public ResponseEntity<ApiError> handleChangedBookingAgreement(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError("INS_AGREEMENT_CHANGED", "平台协议已更新，请阅读新版本后确认", traceId(request)));
    }

    @ExceptionHandler(IdempotencyConflictException.class)
    public ResponseEntity<ApiError> handleIdempotencyConflict(
            IdempotencyConflictException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError(
                        "INS_IDEMPOTENCY_KEY_REUSED",
                        "幂等键已用于不同请求",
                        traceId(request)));
    }

    @ExceptionHandler(TimeSlotFullException.class)
    public ResponseEntity<ApiError> handleTimeSlotFull(
            TimeSlotFullException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError(
                        "INS_TIME_SLOT_FULL",
                        "该时段刚刚约满，请重新选择",
                        traceId(request)));
    }

    @ExceptionHandler(TimeSlotTooSoonException.class)
    public ResponseEntity<ApiError> handleTimeSlotTooSoon(
            TimeSlotTooSoonException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError(
                        "INS_TIME_SLOT_TOO_SOON",
                        "该时段需提前1小时预约，请重新选择",
                        traceId(request)));
    }

    @ExceptionHandler(ReservationCancellationNotAllowedException.class)
    public ResponseEntity<ApiError> handleReservationCancellationNotAllowed(
            ReservationCancellationNotAllowedException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError(
                        "INS_RESERVATION_NOT_CANCELLABLE",
                        "当前订单状态不允许取消",
                        traceId(request)));
    }

    @ExceptionHandler(ReservationVersionConflictException.class)
    public ResponseEntity<ApiError> handleReservationVersionConflict(
            ReservationVersionConflictException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.PRECONDITION_FAILED)
                .body(new ApiError(
                        "INS_VERSION_CONFLICT",
                        "页面数据已更新，请刷新后重试",
                        traceId(request)));
    }

    @ExceptionHandler(InspectionCatalogCityNotEnabledException.class)
    public ResponseEntity<ApiError> handleCatalogCityNotEnabled(
            InspectionCatalogCityNotEnabledException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ApiError(
                        "INS_CATALOG_CITY_NOT_ENABLED",
                        "当前城市暂未开通巡检服务",
                        traceId(request)));
    }

    @ExceptionHandler(InspectionPortalConfigUnavailableException.class)
    public ResponseEntity<ApiError> handlePortalConfigUnavailable(
            InspectionPortalConfigUnavailableException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new ApiError(
                        "INS_CATALOG_CONFIG_UNAVAILABLE",
                        "入口配置暂不可用",
                        traceId(request)));
    }

    @ExceptionHandler({
            ReservationNotFoundException.class,
            InspectionServiceNotFoundException.class,
            ActivityNotFoundException.class,
            VenueNotFoundException.class,
            MallProductNotFoundException.class,
            NotificationNotFoundException.class,
            AddressNotFoundException.class,
            ProServiceNotFoundException.class,
            ContentNotFoundException.class
    })
    public ResponseEntity<ApiError> handleReservationNotFound(
            RuntimeException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ApiError("COMMON_NOT_FOUND", "资源不存在", traceId(request)));
    }

    @ExceptionHandler(PlanFlowException.class)
    public ResponseEntity<ApiError> handlePlanFlow(
            PlanFlowException exception,
            HttpServletRequest request
    ) {
        HttpStatus status;
        String code;
        String message;
        java.util.Map<String, Object> details = null;
        switch (exception.error()) {
            case INVALID_ARGUMENT -> {
                status = HttpStatus.BAD_REQUEST;
                code = "COMMON_INVALID_ARGUMENT";
                message = "方案信息无效";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case IDEMPOTENCY_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "INS_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "INS_VERSION_CONFLICT";
                message = "页面数据已更新，请刷新后重试";
            }
            case RESERVATION_STATE_INVALID -> {
                status = HttpStatus.CONFLICT;
                code = "INS_RESERVATION_STATE_INVALID";
                message = "预约状态不允许发布方案";
            }
            case QUOTE_AMOUNT_MISMATCH -> {
                status = HttpStatus.CONFLICT;
                code = "INSPECTION_QUOTE_AMOUNT_MISMATCH";
                message = "方案总额必须与客户选定的报价一致";
            }
            case PLAN_NOT_PUBLISHED -> {
                status = HttpStatus.CONFLICT;
                code = "INS_PLAN_NOT_PUBLISHED";
                message = "方案尚未发布或已失效";
            }
            case PLAN_EXPIRED -> {
                status = HttpStatus.CONFLICT;
                code = "INS_PLAN_EXPIRED";
                message = "方案已过期";
            }
            case PLAN_ALREADY_CONFIRMED -> {
                status = HttpStatus.CONFLICT;
                code = "INS_PLAN_ALREADY_CONFIRMED";
                message = "方案已确认";
            }
            case ORDER_STATE_INVALID -> {
                status = HttpStatus.CONFLICT;
                code = "INS_ORDER_STATE_INVALID";
                message = "服务单当前状态不允许此操作";
            }
            case VISIT_STATE_INVALID -> {
                status = HttpStatus.CONFLICT;
                code = "INS_VISIT_STATE_INVALID";
                message = "这次巡检当前状态不允许此操作";
            }
            case VISIT_OUT_OF_ORDER -> {
                status = HttpStatus.CONFLICT;
                code = "INS_VISIT_OUT_OF_ORDER";
                message = "上一次巡检现场完成后才能开工";
            }
            case DELIVERY_STATE_INVALID -> {
                status = HttpStatus.CONFLICT;
                code = "INS_DELIVERY_STATE_INVALID";
                message = "交付当前状态不允许此操作";
            }
            case DELIVERY_FILES_INVALID -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "INS_DELIVERY_FILES_INVALID";
                message = "交付文件不完整或无效";
            }
            case DELIVERY_POINT_COUNT_MISMATCH -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "INS_DELIVERY_POINT_COUNT_MISMATCH";
                DeliveryPointCountMismatchException mismatch = (DeliveryPointCountMismatchException) exception;
                message = "KML 点位数必须和塔数一致（塔数 " + mismatch.towerCount() + "，点位数 "
                        + (mismatch.pointCount() == null ? "未填" : mismatch.pointCount()) + "）";
                details = new java.util.LinkedHashMap<>();
                details.put("towerCount", mismatch.towerCount());
                details.put("pointCount", mismatch.pointCount());
            }
            case ONLINE_PAYMENT_DISABLED -> {
                status = HttpStatus.CONFLICT;
                code = "INS_ONLINE_PAYMENT_DISABLED";
                message = "平台暂未开启巡检在线支付，请重新打开方案选择线下结算";
            }
            case PROVIDER_PAYMENT_UNAVAILABLE -> {
                status = HttpStatus.CONFLICT;
                code = "INS_PROVIDER_PAYMENT_UNAVAILABLE";
                message = "服务商暂未开通在线收款，暂不能确认方案或付款，请联系服务商";
            }
            case PAYMENT_NOT_DUE -> {
                status = HttpStatus.CONFLICT;
                code = "INS_PAYMENT_NOT_DUE";
                message = "这笔款项现在不需要支付";
            }
            case ORDER_NOT_CANCELLABLE -> {
                status = HttpStatus.CONFLICT;
                code = "INS_ORDER_NOT_CANCELLABLE";
                message = "巡检已开始，不能在线取消，请联系客服协商";
            }
            case RESCHEDULE_NOT_ALLOWED -> {
                status = HttpStatus.CONFLICT;
                code = "INS_RESCHEDULE_NOT_ALLOWED";
                message = "巡检开始前 24 小时内或已有待处理的申请，不能再申请改期";
            }
            case RESCHEDULE_STATE_INVALID -> {
                status = HttpStatus.CONFLICT;
                code = "INS_RESCHEDULE_STATE_INVALID";
                message = "改期申请已处理";
            }
            default -> throw new IllegalStateException(
                    "unhandled plan error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request), details));
    }

    /** 需求与报价（F1，契约 openapi-demand.yaml 的 DemandErrorCode）。DEMAND_INCOMPLETE 的 details.field 指出第一处缺项。 */
    @ExceptionHandler(DemandException.class)
    public ResponseEntity<ApiError> handleDemand(DemandException exception, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        java.util.Map<String, Object> details = null;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "DEMAND_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case INCOMPLETE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "DEMAND_INCOMPLETE";
                String field = exception.field() == null ? "" : exception.field();
                message = switch (field) {
                    case "cityCode" -> "请选择服务城市";
                    case "address" -> "请填写服务地点";
                    case "scope" -> "请填写作业范围";
                    case "dueDate" -> "期望完成日期不能早于今天";
                    case "deliverables" -> "请至少选择一项交付物";
                    case "invitedProviderIds" -> "请邀请 1–3 家服务这个城市的服务商";
                    default -> "需求还没有填完整";
                };
                details = java.util.Map.of("field", field);
            }
            case INQUIRY_SERVICE_UNAVAILABLE -> {
                code = "DEMAND_INQUIRY_SERVICE_UNAVAILABLE";
                message = "这项服务在所选城市暂时不能受理询价";
            }
            case INQUIRY_TARGET_CHANGED -> {
                code = "DEMAND_INQUIRY_TARGET_CHANGED";
                message = "询价只发送给所选服务的提供方，请核对询价对象";
            }
            case FULFILLMENT_CLIENT_OUTDATED -> {
                code = "DEMAND_FULFILLMENT_CLIENT_OUTDATED";
                message = "请刷新页面或更新客户端，从「需求与报价」进入「完善现场信息」";
            }
            case BOOKING_CONFLICT -> {
                code = "DEMAND_BOOKING_CONFLICT";
                message = "已收到这份需求的现场资料，请查看履约进度";
            }
            case BOOKING_SERVICE_UNAVAILABLE -> {
                code = "DEMAND_BOOKING_SERVICE_UNAVAILABLE";
                message = "中选机构暂不可承接巡检，请联系平台";
            }
            case STATE_INVALID -> {
                code = "DEMAND_STATE_INVALID";
                message = "需求当前状态不允许这个操作";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "DEMAND_VERSION_CONFLICT";
                message = "需求已更新，请刷新后重试";
            }
            case QUOTING_CLOSED -> {
                code = "DEMAND_QUOTING_CLOSED";
                message = "报价已截止，不能再报价或改价";
            }
            case QUOTE_CHANGED -> {
                code = "DEMAND_QUOTE_CHANGED";
                message = "这份报价已更新或撤回，请刷新后再选";
            }
            case QUOTE_EXPIRED -> {
                code = "DEMAND_QUOTE_EXPIRED";
                message = "这份报价已过有效期";
            }
            case QUOTE_LOCKED -> {
                code = "DEMAND_QUOTE_LOCKED";
                message = "报价已被选中或需求已结束，不能再修改";
            }
            default -> throw new IllegalStateException("unhandled demand error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request), details));
    }

    /** 到馆预约（E10，契约 openapi-experience.yaml 1.1.0 的 VenueErrorCode）。 */
    @ExceptionHandler(RentalException.class)
    public ResponseEntity<ApiError> handleRental(RentalException exception, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "RENTAL_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case OFFER_UNAVAILABLE -> {
                code = "RENTAL_OFFER_UNAVAILABLE";
                message = "这款设备现在不能在这个城市租用";
            }
            case PAYMENT_UNAVAILABLE -> {
                code = "RENTAL_PAYMENT_UNAVAILABLE";
                message = "该商家暂未开通在线支付";
            }
            case ADDRESS_NOT_FOUND -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "RENTAL_ADDRESS_NOT_FOUND";
                message = "使用地点不存在，请重新选择";
            }
            case STATE_INVALID -> {
                code = "RENTAL_STATE_INVALID";
                message = "当前状态不允许这个操作";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "RENTAL_VERSION_CONFLICT";
                message = "询价单已更新，请刷新后重试";
            }
            case QUOTE_CHANGED -> {
                code = "RENTAL_QUOTE_CHANGED";
                message = "商家已更新报价，请核对后再确认";
            }
            case QUOTE_EXPIRED -> {
                code = "RENTAL_QUOTE_EXPIRED";
                message = "报价已过期，请重新询价或联系商家更新报价";
            }
            case SCHEDULE_UNAVAILABLE -> {
                code = "RENTAL_SCHEDULE_UNAVAILABLE";
                message = "商家这段时间不能出租";
            }
            case START_DATE_PASSED -> {
                code = "RENTAL_START_DATE_PASSED";
                message = "起租日已过，请重新询价";
            }
            case TERMS_NOT_AGREED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "RENTAL_TERMS_NOT_AGREED";
                message = "请先核对租期、费用与合同条款";
            }
            case REFUND_NOT_ALLOWED -> {
                code = "RENTAL_REFUND_NOT_ALLOWED";
                message = "这张订单现在不能在线退款";
            }
            default -> throw new IllegalStateException("unhandled rental error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    /** 线上体验记录（S5-4，契约 openapi-experience.yaml 1.4.0 的 ExperienceErrorCode）。 */
    @ExceptionHandler(ExperienceRecordException.class)
    public ResponseEntity<ApiError> handleExperienceRecord(
            ExperienceRecordException exception,
            HttpServletRequest request
    ) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case NOT_RECORDABLE -> {
                code = "EXPERIENCE_NOT_RECORDABLE";
                message = "这个体验项目暂时不能记录";
            }
            default -> throw new IllegalStateException("unhandled experience record error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    /** 课程（S5-5，契约 openapi-course.yaml 1.0.0 的 CourseErrorCode）。不能退款时 details.reason 是原因。 */
    @ExceptionHandler(CourseException.class)
    public ResponseEntity<ApiError> handleCourse(CourseException exception, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "COURSE_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case NOT_PURCHASABLE -> {
                code = "COURSE_NOT_PURCHASABLE";
                message = "这门课现在不能购买";
            }
            case PAYMENT_UNAVAILABLE -> {
                code = "COURSE_PAYMENT_UNAVAILABLE";
                message = "开课机构暂未开通在线支付";
            }
            case ALREADY_OWNED -> {
                code = "COURSE_ALREADY_OWNED";
                message = "你已经开通了这门课";
            }
            case AMOUNT_CHANGED -> {
                code = "COURSE_AMOUNT_CHANGED";
                message = "课程价格有变化，请核对后再报名";
            }
            case NOT_LEARNABLE -> {
                code = "COURSE_NOT_LEARNABLE";
                message = "课程没有开通或已过期";
            }
            case LESSON_NOT_STARTED -> {
                code = "COURSE_LESSON_NOT_STARTED";
                message = "这节课还没有开始播放";
            }
            case REFUND_NOT_ALLOWED -> {
                code = "COURSE_REFUND_NOT_ALLOWED";
                message = "这门课现在不能在线退款";
            }
            default -> throw new IllegalStateException("unhandled course error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request), exception.details()));
    }

    @ExceptionHandler(ServiceOrderException.class)
    public ResponseEntity<ApiError> handleServiceOrder(ServiceOrderException exception, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case BOOKING_UNAVAILABLE -> {
                code = "SERVICE_ORDER_BOOKING_UNAVAILABLE";
                message = "这项服务当前无法在所选城市直接预约，请返回服务详情";
            }
            case BOOKING_KEY_REUSED -> {
                code = "SERVICE_ORDER_BOOKING_KEY_REUSED";
                message = "本次预约内容已有变化，请重新提交";
            }
            case STATE_INVALID -> {
                code = "SERVICE_ORDER_STATE_INVALID";
                message = "订单现在的状态不能做这个操作";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "SERVICE_ORDER_VERSION_CONFLICT";
                message = "订单已有变化，请刷新后重试";
            }
            case PLAN_CHANGED -> {
                code = "SERVICE_ORDER_PLAN_CHANGED";
                message = "服务商已更新方案，请查看最新一版后再确认";
            }
            case DELIVERY_CHANGED -> {
                code = "SERVICE_ORDER_DELIVERY_CHANGED";
                message = "交付已有变化，请刷新后再验收";
            }
            case TERMS_NOT_AGREED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "SERVICE_ORDER_TERMS_NOT_AGREED";
                message = "请先核对方案的服务范围、金额与交付约定";
            }
            case PAYMENT_UNAVAILABLE -> {
                code = "SERVICE_ORDER_PAYMENT_UNAVAILABLE";
                message = "服务商暂未开通在线收款";
            }
            case REFUND_NOT_ALLOWED -> {
                code = "SERVICE_ORDER_REFUND_NOT_ALLOWED";
                message = "这张订单现在不能退这笔款";
            }
            case FILE_INVALID -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "SERVICE_ORDER_FILE_INVALID";
                message = "文件不符合要求";
            }
            case FILE_STORE_UNAVAILABLE -> {
                status = HttpStatus.SERVICE_UNAVAILABLE;
                code = "SERVICE_ORDER_FILE_STORE_UNAVAILABLE";
                message = "文件存储暂时不可用";
            }
            default -> throw new IllegalStateException("unhandled service order error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(VenueBookingException.class)
    public ResponseEntity<ApiError> handleVenueBooking(
            VenueBookingException exception,
            HttpServletRequest request
    ) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "VENUE_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case SESSION_NOT_OPEN -> {
                code = "VENUE_SESSION_NOT_OPEN";
                message = "这一场已经开始或停止预约，请换一场";
            }
            case PARTICIPANT_NOT_ELIGIBLE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "VENUE_PARTICIPANT_NOT_ELIGIBLE";
                message = "有参与人不满这个项目的最低年龄";
            }
            case PARTICIPANT_ALREADY_BOOKED -> {
                code = "VENUE_PARTICIPANT_ALREADY_BOOKED";
                message = "有参与人已经约过这一场";
            }
            case SEATS_NOT_ENOUGH -> {
                code = "VENUE_SEATS_NOT_ENOUGH";
                message = "余位不够了，请减少人数或换一场";
            }
            case AMOUNT_CHANGED -> {
                code = "VENUE_AMOUNT_CHANGED";
                message = "项目价格有变化，请重新确认";
            }
            case PAYMENT_UNAVAILABLE -> {
                code = "VENUE_PAYMENT_UNAVAILABLE";
                message = "场馆暂未开通在线支付";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "VENUE_VERSION_CONFLICT";
                message = "预约已更新，请刷新后重试";
            }
            case RESCHEDULE_NOT_ALLOWED -> {
                code = "VENUE_RESCHEDULE_NOT_ALLOWED";
                message = "这张预约现在不能改期";
            }
            case CANCEL_NOT_ALLOWED -> {
                code = "VENUE_CANCEL_NOT_ALLOWED";
                message = "这张预约现在不能取消";
            }
            case CHECKIN_NOT_OPEN -> {
                code = "VENUE_CHECKIN_NOT_OPEN";
                message = "不在核销时间内";
            }
            case CODE_NOT_VALID -> {
                code = "VENUE_CODE_NOT_VALID";
                message = "核销码已作废";
            }
            default -> throw new IllegalStateException("unhandled venue booking error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request)));
    }

    /** 核销工作台（S3-3，契约 openapi-checkin-workbench.yaml）：被拦下的核销，那条已落库的记录放在 details.record。 */
    @ExceptionHandler(CheckinRejectedException.class)
    public ResponseEntity<ApiError> handleCheckinRejected(
            CheckinRejectedException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new ApiError(
                exception.code(),
                exception.message(),
                traceId(request),
                java.util.Map.of("record", exception.record())));
    }

    /** 核销工作台里活动凭证一半的业务拒绝。 */
    @ExceptionHandler(ActivityCheckinException.class)
    public ResponseEntity<ApiError> handleActivityCheckin(
            ActivityCheckinException exception,
            HttpServletRequest request
    ) {
        return checkinError(exception.reason().name(), request);
    }

    /** 核销工作台里到馆预约一半的业务拒绝，和活动的一半用同一套错误码。 */
    @ExceptionHandler(VenueCheckinException.class)
    public ResponseEntity<ApiError> handleVenueCheckin(
            VenueCheckinException exception,
            HttpServletRequest request
    ) {
        return checkinError(exception.reason().name(), request);
    }

    private ResponseEntity<ApiError> checkinError(String reason, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (reason) {
            case "NOT_FOUND" -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case "FORBIDDEN" -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case "NOT_OPEN" -> {
                code = "CHECKIN_NOT_OPEN";
                message = "还没到这一场的核销时间";
            }
            case "ACTION_NOT_ALLOWED" -> {
                code = "CHECKIN_ACTION_NOT_ALLOWED";
                message = "这条记录不能这样处理";
            }
            case "ALREADY_RESOLVED" -> {
                code = "CHECKIN_ALREADY_RESOLVED";
                message = "这条异常已经登记过";
            }
            case "RELEASE_NOT_ALLOWED" -> {
                code = "CHECKIN_RELEASE_NOT_ALLOWED";
                message = "这张凭证现在不能放行";
            }
            case "SEATS_NOT_ENOUGH" -> {
                code = "CHECKIN_SEATS_NOT_ENOUGH";
                message = "当前场次余位不足";
            }
            default -> throw new IllegalStateException("unhandled check-in error " + reason);
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(ActivityEnrollmentException.class)
    public ResponseEntity<ApiError> handleActivityEnrollment(
            ActivityEnrollmentException exception,
            HttpServletRequest request
    ) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "ACT_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case PARTICIPANT_DUPLICATE -> {
                code = "ACT_PARTICIPANT_DUPLICATE";
                message = "该参与人已在列表中，无需重复添加";
            }
            case PARTICIPANT_LIMIT -> {
                code = "ACT_PARTICIPANT_LIMIT";
                message = "参与人数量已达上限";
            }
            case PARTICIPANT_NOT_ELIGIBLE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "ACT_PARTICIPANT_NOT_ELIGIBLE";
                message = "有参与人不符合这场活动的报名条件";
            }
            case PARTICIPANT_ALREADY_ENROLLED -> {
                code = "ACT_PARTICIPANT_ALREADY_ENROLLED";
                message = "有参与人已经报过这一场";
            }
            case ENROLLMENT_UNSUPPORTED -> {
                code = "ACT_ENROLLMENT_UNSUPPORTED";
                message = "该活动暂不支持在线报名";
            }
            case ENROLLMENT_NOT_OPEN -> {
                code = "ACT_ENROLLMENT_NOT_OPEN";
                message = "这一场已停止报名";
            }
            case SESSION_FULL -> {
                code = "ACT_SESSION_FULL";
                message = "名额不够了，请减少人数或换一场";
            }
            case CANCEL_NOT_ALLOWED -> {
                code = "ACT_CANCEL_NOT_ALLOWED";
                message = "活动已开始或已签到，不能取消";
            }
            case CHECKIN_NOT_OPEN -> {
                code = "ACT_CHECKIN_NOT_OPEN";
                message = "当前不在签到时间内";
            }
            case TICKET_NOT_VALID -> {
                code = "ACT_TICKET_NOT_VALID";
                message = "凭证已取消或还没付款";
            }
            case AMOUNT_CHANGED -> {
                code = "ACTIVITY_AMOUNT_CHANGED";
                message = "活动价格有变化，请重新确认";
            }
            case PAYMENT_UNAVAILABLE -> {
                code = "ACTIVITY_PAYMENT_UNAVAILABLE";
                message = "主办方暂未开通在线支付";
            }
            case WAITLIST_NOT_AVAILABLE -> {
                code = "ACT_WAITLIST_NOT_AVAILABLE";
                message = "这一场现在不能候补";
            }
            case WAITLIST_ALREADY_JOINED -> {
                code = "ACT_WAITLIST_ALREADY_JOINED";
                message = "有参与人已经在这一场候补";
            }
            case WAITLIST_STATE_INVALID -> {
                code = "ACT_WAITLIST_STATE_INVALID";
                message = "候补状态已经变了，请刷新后再看";
            }
            case RESCHEDULE_NOT_ALLOWED -> {
                code = "ACT_RESCHEDULE_NOT_ALLOWED";
                message = "这张报名单现在不能改期";
            }
            case RESULT_NOT_ALLOWED -> {
                code = "ACT_RESULT_NOT_ALLOWED";
                message = "只能给已签到的参与人录入结果";
            }
            case RESULT_VERSION_CONFLICT -> {
                code = "ACT_RESULT_VERSION_CONFLICT";
                message = "结果刚被修改过，请刷新后重试";
            }
            default -> throw new IllegalStateException(
                    "unhandled activity enrollment error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(AddressLimitException.class)
    public ResponseEntity<ApiError> handleAddressLimit(
            AddressLimitException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError("ACCOUNT_ADDRESS_LIMIT", "收货地址数量已达上限", traceId(request)));
    }

    @ExceptionHandler(MallCartException.class)
    public ResponseEntity<ApiError> handleMallCart(
            MallCartException exception,
            HttpServletRequest request
    ) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case NOT_PURCHASABLE -> {
                code = "MALL_CART_NOT_PURCHASABLE";
                message = "租赁和询价商品不能加入购物车";
            }
            case NOT_SOLD_IN_CITY -> {
                code = "MALL_CART_NOT_SOLD_IN_CITY";
                message = "这个商家在当前城市不卖这件商品";
            }
            case CART_FULL -> {
                code = "MALL_CART_FULL";
                message = "购物车已满，请先清理一些商品";
            }
            case MULTIPLE_MERCHANTS -> {
                code = "MALL_CHECKOUT_MULTIPLE_MERCHANTS";
                message = "每次只能结算一个商家";
            }
            case ITEM_UNAVAILABLE -> {
                code = "MALL_CHECKOUT_ITEM_UNAVAILABLE";
                message = "有商品已失效，请回到购物车重新选择";
            }
            case OUT_OF_STOCK -> {
                code = "MALL_CART_OUT_OF_STOCK";
                message = "这个规格暂时缺货或现货不足";
            }
            default -> throw new IllegalStateException("unhandled mall cart error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(SupportException.class)
    public ResponseEntity<ApiError> handleSupport(SupportException exception, HttpServletRequest request) {
        HttpStatus status;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "SUPPORT_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case COUNTERPART_UNAVAILABLE -> {
                status = HttpStatus.CONFLICT;
                code = "SUPPORT_COUNTERPART_UNAVAILABLE";
                message = "对方暂时不能接收消息";
            }
            // 运营端处理反馈（契约 contracts/openapi-ops-feedback.yaml）。
            case ALREADY_HANDLED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_FEEDBACK_ALREADY_HANDLED";
                message = "这条反馈已经处理过了";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_VERSION_CONFLICT";
                message = "数据已被他人修改，请刷新后重试";
            }
            default -> throw new IllegalStateException("unmapped support error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    /** 收藏（契约 contracts/openapi-favorite.yaml 1.0.0）的业务拒绝。 */
    @ExceptionHandler(FavoriteException.class)
    public ResponseEntity<ApiError> handleFavorite(FavoriteException exception, HttpServletRequest request) {
        HttpStatus status;
        String code;
        String message;
        switch (exception.error()) {
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case TARGET_UNAVAILABLE -> {
                status = HttpStatus.CONFLICT;
                code = "FAVORITE_TARGET_UNAVAILABLE";
                message = "该内容已下架或当前城市不提供，不能收藏";
            }
            case LIMIT_REACHED -> {
                status = HttpStatus.CONFLICT;
                code = "FAVORITE_LIMIT_REACHED";
                message = "收藏已满 500 条，请先取消一些";
            }
            default -> throw new IllegalStateException("unmapped favorite error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    /** 发现页视频（契约 contracts/openapi-content.yaml 1.2.0）的业务拒绝。 */
    @ExceptionHandler(ContentException.class)
    public ResponseEntity<ApiError> handleContent(ContentException exception, HttpServletRequest request) {
        HttpStatus status;
        String code;
        String message;
        switch (exception.error()) {
            case UNAUTHORIZED -> {
                status = HttpStatus.UNAUTHORIZED;
                code = "COMMON_UNAUTHORIZED";
                message = "请先登录";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "CONTENT_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case COMMENT_BLOCKED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "CONTENT_COMMENT_BLOCKED";
                message = "评论里有不允许发布的内容";
            }
            case COMMENT_TOO_FREQUENT -> {
                status = HttpStatus.TOO_MANY_REQUESTS;
                code = "CONTENT_COMMENT_TOO_FREQUENT";
                message = "评论太频繁，请稍后再试";
            }
            case PROFILE_BLOCKED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "CONTENT_PROFILE_BLOCKED";
                message = "昵称或简介包含联系方式或不允许发布的内容，请修改";
            }
            case SUBMISSION_BLOCKED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "CONTENT_SUBMISSION_BLOCKED";
                message = "投稿中有不允许发布的内容";
            }
            case SUBMISSION_TOO_MANY -> {
                status = HttpStatus.TOO_MANY_REQUESTS;
                code = "CONTENT_SUBMISSION_TOO_MANY";
                message = "这类待审核的投稿太多了，等审核完再发";
            }
            default -> throw new IllegalStateException("unmapped content error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(MallInquiryException.class)
    public ResponseEntity<ApiError> handleMallInquiry(MallInquiryException exception, HttpServletRequest request) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "MALL_INQUIRY_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case OFFER_UNAVAILABLE -> {
                code = "MALL_INQUIRY_OFFER_UNAVAILABLE";
                message = "有商家在这个城市不再供应这件商品";
            }
            case MERCHANT_UNAVAILABLE -> {
                code = "MALL_INQUIRY_MERCHANT_UNAVAILABLE";
                message = "有商家暂未开通在线支付，不能向它询价";
            }
            case STATE_INVALID -> {
                code = "MALL_INQUIRY_STATE_INVALID";
                message = "询价单当前状态不允许这个操作";
            }
            case QUOTING_CLOSED -> {
                code = "MALL_INQUIRY_QUOTING_CLOSED";
                message = "报价已截止，不能再报价或改价";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "MALL_INQUIRY_VERSION_CONFLICT";
                message = "询价单已更新，请刷新后重试";
            }
            case QUOTE_CHANGED -> {
                code = "MALL_INQUIRY_QUOTE_CHANGED";
                message = "这份报价已更新或撤回，请刷新后再选";
            }
            case QUOTE_EXPIRED -> {
                code = "MALL_INQUIRY_QUOTE_EXPIRED";
                message = "这份报价已过有效期，请重新询价";
            }
            case QUOTE_NOT_CHOSEN -> {
                code = "MALL_INQUIRY_QUOTE_NOT_CHOSEN";
                message = "只能按选定的报价下单";
            }
            default -> throw new IllegalStateException("unhandled mall inquiry error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(TradeException.class)
    public ResponseEntity<ApiError> handleTrade(
            TradeException exception,
            HttpServletRequest request
    ) {
        HttpStatus status = HttpStatus.CONFLICT;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case FORBIDDEN -> {
                status = HttpStatus.FORBIDDEN;
                code = "COMMON_FORBIDDEN";
                message = "无权限访问";
            }
            case IDEMPOTENCY_CONFLICT -> {
                code = "TRADE_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case AMOUNT_CHANGED -> {
                code = "TRADE_AMOUNT_CHANGED";
                message = "商品价格有变化，请确认后重新提交";
            }
            case ADDRESS_REQUIRED -> {
                code = "TRADE_ADDRESS_REQUIRED";
                message = "请先添加收货地址";
            }
            case DELIVERY_UNAVAILABLE -> {
                code = "TRADE_DELIVERY_UNAVAILABLE";
                message = "这种配送方式现在不可用，请重新选择";
            }
            case RETURN_CONFIRMATION_REQUIRED -> {
                code = "TRADE_RETURN_CONFIRMATION_REQUIRED";
                message = "商品退货条件有变化，请核对后再提交";
            }
            case MERCHANT_PAYMENT_UNAVAILABLE -> {
                code = "TRADE_MERCHANT_PAYMENT_UNAVAILABLE";
                message = "该商家暂未开通在线支付";
            }
            case ORDER_STATE_INVALID -> {
                code = "TRADE_ORDER_STATE_INVALID";
                message = "订单当前状态不允许这个操作";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.PRECONDITION_FAILED;
                code = "TRADE_VERSION_CONFLICT";
                message = "订单已更新，请刷新后重试";
            }
            case ORDER_EXPIRED -> {
                code = "TRADE_ORDER_EXPIRED";
                message = "订单已超过付款时间";
            }
            case CHANNEL_UNAVAILABLE -> {
                status = HttpStatus.SERVICE_UNAVAILABLE;
                code = "TRADE_CHANNEL_UNAVAILABLE";
                message = "微信支付暂不可用，请稍后再试";
            }
            case PICKUP_CODE_INVALID -> {
                code = "TRADE_PICKUP_CODE_INVALID";
                message = "取货码不对，或输错次数太多已锁定";
            }
            case REFUND_EXCEEDS_PAID -> {
                code = "TRADE_REFUND_EXCEEDS_PAID";
                message = "退款金额超过可退金额";
            }
            case REFUND_LIMIT_REACHED -> {
                code = "TRADE_REFUND_LIMIT_REACHED";
                message = "这笔订单已不能再退款";
            }
            case RECONCILIATION_NOT_READY -> {
                code = "TRADE_RECONCILIATION_NOT_READY";
                message = "这一天的账单还没有全部导入";
            }
            case QUOTE_ALREADY_ORDERED -> {
                code = "TRADE_INQUIRY_QUOTE_ORDERED";
                message = "这份报价已经下过单，请到商品订单里查看";
            }
            case ACCOUNT_CLOSING -> {
                code = "TRADE_ACCOUNT_CLOSING";
                message = "账号注销处理中，不能下单和付款；撤回注销申请后恢复";
            }
            // 支付、退款服务会接住这两个；万一漏出来，对买家来说就是“订单状态变了”。
            case PAYMENT_IN_PROGRESS, REFUND_REQUIRED -> {
                code = "TRADE_ORDER_STATE_INVALID";
                message = "订单当前状态不允许这个操作";
            }
            default -> throw new IllegalStateException("unhandled trade error " + exception.error());
        }
        return ResponseEntity.status(status)
                .body(new ApiError(code, message, traceId(request)));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiError> handleUnsupportedMethod(
            HttpRequestMethodNotSupportedException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(exception.getStatusCode()).headers(exception.getHeaders())
                .body(new ApiError("COMMON_METHOD_NOT_ALLOWED", "不支持该请求方法", traceId(request)));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> handleNoResource(
            NoResourceFoundException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ApiError("COMMON_NOT_FOUND", "资源不存在", traceId(request)));
    }

    @ExceptionHandler(FileUploadValidationException.class)
    public ResponseEntity<ApiError> handleFileUploadValidation(
            FileUploadValidationException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.badRequest()
                .body(new ApiError("COMMON_INVALID_ARGUMENT", "文件参数无效", traceId(request)));
    }

    @ExceptionHandler(FileTypeUnsupportedException.class)
    public ResponseEntity<ApiError> handleUnsupportedFileType(
            FileTypeUnsupportedException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
                .body(new ApiError(
                        "INS_FILE_TYPE_UNSUPPORTED",
                        "不支持该文件类型",
                        traceId(request)));
    }

    @ExceptionHandler({FileTooLargeException.class, FileCountExceededException.class})
    public ResponseEntity<ApiError> handleFileLimit(
            RuntimeException exception,
            HttpServletRequest request
    ) {
        String code = exception instanceof FileTooLargeException
                ? "INS_FILE_TOO_LARGE"
                : "INS_FILE_COUNT_EXCEEDED";
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                .body(new ApiError(code, "文件超出允许限制", traceId(request)));
    }

    @ExceptionHandler(FileUploadConflictException.class)
    public ResponseEntity<ApiError> handleFileUploadConflict(
            FileUploadConflictException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ApiError(
                        "INS_ATTACHMENT_NOT_READY",
                        "文件状态不允许当前操作",
                        traceId(request)));
    }

    @ExceptionHandler(ObjectStorageException.class)
    public ResponseEntity<ApiError> handleObjectStorageFailure(
            ObjectStorageException exception,
            HttpServletRequest request
    ) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new ApiError(
                        "INS_STORAGE_UNAVAILABLE",
                        "文件存储暂不可用，请稍后重试",
                        traceId(request)));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpectedException(
            Exception exception,
            HttpServletRequest request
    ) {
        String traceId = traceId(request);
        LOGGER.error("Unhandled API failure traceId={}", traceId, exception);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(new ApiError("COMMON_INTERNAL_ERROR", "系统繁忙，请稍后重试", traceId));
    }

    /** 运营端“城市开通”（契约 contracts/openapi-ops-city.yaml）的业务拒绝。 */
    @ExceptionHandler(CityOperationException.class)
    public ResponseEntity<ApiError> handleCityOperation(CityOperationException exception,
                                                        HttpServletRequest request) {
        return switch (exception.error()) {
            case NOT_FOUND -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(new ApiError("COMMON_NOT_FOUND", "资源不存在", traceId(request)));
            case VERSION_CONFLICT -> ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new ApiError("OPS_VERSION_CONFLICT", "数据已被他人修改，请刷新后重试", traceId(request)));
            case STATUS_UNCHANGED -> ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new ApiError("OPS_CITY_STATUS_UNCHANGED", "城市已经是这个状态", traceId(request)));
        };
    }

    /** 运营端“机构入驻与资质审核”（契约 contracts/openapi-ops-organization.yaml）的业务拒绝。 */
    @ExceptionHandler(OnboardingException.class)
    public ResponseEntity<ApiError> handleOnboarding(OnboardingException exception, HttpServletRequest request) {
        HttpStatus status;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_VERSION_CONFLICT";
                message = "数据已被他人修改，请刷新后重试";
            }
            case IDEMPOTENCY_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case CITY_UNKNOWN -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_CITY_UNKNOWN";
                message = "城市不在平台城市目录里";
            }
            case LOGIN_NAME_TAKEN -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_LOGIN_NAME_TAKEN";
                message = "登录名已被占用";
            }
            case SUBJECT_EXISTS -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_SUBJECT_EXISTS";
                message = "该信用代码已有机构档案，请联系平台在原档案办理";
            }
            case SUBJECT_UNVERIFIED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_SUBJECT_UNVERIFIED";
                message = "存在尚未登记信用代码的同名机构，请先在原档核实主体";
            }
            case SUBJECT_MISMATCH -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_SUBJECT_MISMATCH";
                message = "信用代码与该机构已有主体不一致，请核对营业执照";
            }
            case ROLE_NOT_GRANTABLE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_ROLE_NOT_GRANTABLE";
                message = "这类机构不能授这个角色";
            }
            case CUSTOMER_ROLE_IN_USE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_CUSTOMER_ROLE_IN_USE";
                message = "此账号仍是企业采购成员，请先移除采购授权，再收回客户角色";
            }
            case LAST_ADMIN_REQUIRED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_LAST_ADMIN_REQUIRED";
                message = "该机构仍有在用员工，请至少保留一名在用机构管理员";
            }
            case QUALIFICATION_NOT_PENDING -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_QUALIFICATION_NOT_PENDING";
                message = "资质资料不是待审核状态";
            }
            case QUALIFICATION_INCOMPLETE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_QUALIFICATION_INCOMPLETE";
                message = "请先上传营业执照，再提交审核";
            }
            case QUALIFICATION_LOCKED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_QUALIFICATION_LOCKED";
                message = "此版本只读，请刷新后按当前状态办理";
            }
            case QUALIFICATION_SELF_REVIEW -> {
                status = HttpStatus.FORBIDDEN;
                code = "OPS_QUALIFICATION_SELF_REVIEW";
                message = "本版申请由当前账号提交，请由另一位平台运营人员审核";
            }
            case ATTACHMENT_LIMIT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_ATTACHMENT_LIMIT";
                message = "附件数量已到上限";
            }
            case FILE_STORE_UNAVAILABLE -> {
                status = HttpStatus.SERVICE_UNAVAILABLE;
                code = "OPS_FILE_STORE_UNAVAILABLE";
                message = "附件存储暂不可用";
            }
            case QUALIFICATION_NOT_APPROVED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_QUALIFICATION_NOT_APPROVED";
                message = "企业资质审核通过后才能开通经营身份";
            }
            case BUSINESS_NOT_ALLOWED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_BUSINESS_NOT_ALLOWED";
                message = "当前机构或经营身份状态不允许此操作，请刷新后核对";
            }
            case PROVIDER_PROFILE_NOT_APPLICABLE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_PROVIDER_PROFILE_NOT_APPLICABLE";
                message = "只有在用的经营机构能开通服务商资料";
            }
            default -> throw new IllegalStateException("unmapped onboarding error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request)));
    }

    /** 运营端“商品与供给”（契约 contracts/openapi-ops-catalog.yaml）的业务拒绝。 */
    @ExceptionHandler(com.lowaltitude.inspection.mall.application.MallOpsException.class)
    public ResponseEntity<ApiError> handleMallOps(com.lowaltitude.inspection.mall.application.MallOpsException exception,
                                                  HttpServletRequest request) {
        java.util.Map<String, Object> details = null;
        HttpStatus status;
        String code;
        String message;
        switch (exception.error()) {
            case NOT_FOUND -> {
                status = HttpStatus.NOT_FOUND;
                code = "COMMON_NOT_FOUND";
                message = "资源不存在";
            }
            case VERSION_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_VERSION_CONFLICT";
                message = "数据已被他人修改，请刷新后重试";
            }
            case IDEMPOTENCY_CONFLICT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_IDEMPOTENCY_KEY_REUSED";
                message = "幂等键已用于不同请求";
            }
            case STATUS_UNCHANGED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_STATUS_UNCHANGED";
                message = "已经是这个状态";
            }
            case OFFER_DUPLICATE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_OFFER_DUPLICATE";
                message = "这个规格、商家、城市已经有一条供给";
            }
            case SKU_LIMIT -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_SKU_LIMIT";
                message = "规格数量已到上限";
            }
            case PRODUCT_INCOMPLETE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_PRODUCT_INCOMPLETE";
                message = "上架前还有必填没有完成";
                details = java.util.Map.of("blockers", exception.blockers());
            }
            case OFFER_INCOMPLETE -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_OFFER_INCOMPLETE";
                message = "规格已停用或缺少价格，不能启用";
            }
            case MERCHANT_UNKNOWN -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_MERCHANT_UNKNOWN";
                message = "商家不是在用的经营机构";
            }
            case MERCHANT_NOT_COLLECTING -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_MERCHANT_NOT_COLLECTING";
                message = "商家没有有效的收款账户";
            }
            case CITY_UNKNOWN -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_CITY_UNKNOWN";
                message = "城市不在平台城市目录里";
            }
            case MEDIA_URL_UNCONTROLLED -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_MEDIA_URL_UNCONTROLLED";
                message = "图片地址不是受控地址";
            }
            case FILE_STORE_UNAVAILABLE -> {
                status = HttpStatus.SERVICE_UNAVAILABLE;
                code = "OPS_FILE_STORE_UNAVAILABLE";
                message = "图片存储暂不可用";
            }
            case MERCHANT_NOT_QUALIFIED -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_MERCHANT_NOT_QUALIFIED";
                message = "资质审核通过前不能上架";
            }
            case PRODUCT_NOT_DELETABLE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_PRODUCT_NOT_DELETABLE";
                message = "仅可删除草稿或已下架，且无未完结订单、有效报价及关联内容的商品";
            }
            case SKU_NOT_DELETABLE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_SKU_NOT_DELETABLE";
                message = "请先停用该规格，并先删除该规格下的供给后再删除";
            }
            case OFFER_NOT_DELETABLE -> {
                status = HttpStatus.CONFLICT;
                code = "OPS_OFFER_NOT_DELETABLE";
                message = "请先停用该供给，且确保无未完结订单、有效报价或库存预占后再删除";
            }
            case OFFER_OWNER_MISMATCH -> {
                status = HttpStatus.UNPROCESSABLE_ENTITY;
                code = "OPS_OFFER_OWNER_MISMATCH";
                message = "商家自建商品仅可配置该创建商家自身的供给，不允许其他商家合售";
            }
            default -> throw new IllegalStateException("unmapped mall ops error " + exception.error());
        }
        return ResponseEntity.status(status).body(new ApiError(code, message, traceId(request), details));
    }

    /** 运营端“收款账户登记”（契约 contracts/openapi-ops-catalog.yaml）的业务拒绝。 */
    @ExceptionHandler(com.lowaltitude.inspection.trade.application.OpsMerchantAccountException.class)
    public ResponseEntity<ApiError> handleMerchantAccount(
            com.lowaltitude.inspection.trade.application.OpsMerchantAccountException exception,
            HttpServletRequest request) {
        return switch (exception.error()) {
            case NOT_FOUND -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(new ApiError("COMMON_NOT_FOUND", "资源不存在", traceId(request)));
            case VERSION_CONFLICT -> ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new ApiError("OPS_VERSION_CONFLICT", "数据已被他人修改，请刷新后重试", traceId(request)));
            case MERCHANT_UNKNOWN -> ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                    .body(new ApiError("OPS_MERCHANT_UNKNOWN", "不是经营机构", traceId(request)));
            case SUB_MCHID_PLACEHOLDER -> ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                    .body(new ApiError("OPS_SUB_MCHID_PLACEHOLDER", "开发占位商户号只能在开发环境使用", traceId(request)));
        };
    }

    /** 运营端“批量导入”（契约 contracts/openapi-ops-import.yaml）的业务拒绝。 */
    @ExceptionHandler(com.lowaltitude.inspection.opsimport.application.OpsImportException.class)
    public ResponseEntity<ApiError> handleOpsImport(
            com.lowaltitude.inspection.opsimport.application.OpsImportException exception,
            HttpServletRequest request) {
        return switch (exception.error()) {
            case NOT_FOUND -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(new ApiError("COMMON_NOT_FOUND", "资源不存在", traceId(request)));
            case HAS_ISSUES -> ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new ApiError("OPS_IMPORT_HAS_ISSUES", "这个批次有问题没解决，不能导入", traceId(request)));
            case NOT_WRITABLE -> ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(new ApiError("OPS_IMPORT_NOT_WRITABLE", "这一类这一版只能预检", traceId(request)));
            case FILE_STORE_UNAVAILABLE -> ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(new ApiError("OPS_FILE_STORE_UNAVAILABLE", "导入文件存储暂不可用", traceId(request)));
        };
    }

    @ExceptionHandler(MallImageSearchService.Unavailable.class)
    public ResponseEntity<ApiError> handleImageSearchUnavailable(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(new ApiError("MALL_IMAGE_SEARCH_UNAVAILABLE", "图片搜索暂不可用，请稍后重试", traceId(request)));
    }

    /** 上传的文件超过大小上限，或少了文件部分。 */
    @ExceptionHandler({
            org.springframework.web.multipart.MaxUploadSizeExceededException.class,
            org.springframework.web.multipart.support.MissingServletRequestPartException.class,
            org.springframework.web.multipart.MultipartException.class
    })
    public ResponseEntity<ApiError> handleMultipart(Exception exception, HttpServletRequest request) {
        // 超过 Servlet 限制的请求在进入控制器之前即被拒绝，和业务层的大小校验使用同一个响应。
        if (exception instanceof org.springframework.web.multipart.MaxUploadSizeExceededException
                && request.getRequestURI().equals(request.getContextPath() + MallImageSearchController.PATH)) {
            return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                    .body(new ApiError("MALL_IMAGE_TOO_LARGE", "请选择不超过 8 MB 的图片", traceId(request)));
        }
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ApiError("COMMON_INVALID_ARGUMENT", "请求参数无效", traceId(request)));
    }

    /** 账号与企业组织（S5-7、S5-8，契约 openapi-identity-account.yaml 的 IdentityAccountErrorCode）。 */
    @ExceptionHandler(com.lowaltitude.inspection.identity.application.account.AccountException.class)
    public ResponseEntity<ApiError> handleAccount(
            com.lowaltitude.inspection.identity.application.account.AccountException exception,
            HttpServletRequest request
    ) {
        var error = exception.error();
        String code = switch (error) {
            case INVALID -> "COMMON_INVALID_ARGUMENT";
            case NOT_FOUND -> "COMMON_NOT_FOUND";
            case UNAUTHORIZED -> "COMMON_UNAUTHORIZED";
            default -> error.name();
        };
        String message = switch (error) {
            case INVALID -> "请求参数无效";
            case NOT_FOUND -> "资源不存在";
            case UNAUTHORIZED -> "账号不可用，请联系平台客服";
            case SMS_CODE_INVALID -> "验证码不正确或已失效";
            case PHONE_TICKET_INVALID -> "验证已失效，请重新验证当前手机号";
            case SMS_TOO_FREQUENT -> "发送太频繁，请稍后再试";
            case PHONE_LOCKED -> "验证码错误次数太多，请 30 分钟后再试";
            case SMS_UNAVAILABLE -> "短信服务暂不可用";
            case WECHAT_PHONE_CODE_INVALID -> "微信手机号授权已失效，请重新点击快捷登录";
            case WECHAT_AUTH_UNAVAILABLE -> "微信快捷登录暂不可用，请稍后重试或使用其他登录方式";
            case PHONE_REQUIRED -> "请先绑定手机号";
            case PHONE_TAKEN -> "这个手机号已绑定其他账号";
            case PHONE_UNCHANGED -> "新手机号和当前手机号相同";
            case PASSWORD_INVALID -> "密码须为 8–64 位，包含字母和数字，无空白，且不超过 72 个 UTF-8 字节";
            case PASSWORD_NOT_ELIGIBLE -> "此账号无法在这里设置登录密码";
            case PASSWORD_ALREADY_SET -> "已设置登录密码";
            case PASSWORD_NOT_SET -> "请先设置登录密码";
            case PASSWORD_CURRENT_INVALID -> "原密码不正确";
            case PASSWORD_UNCHANGED -> "新密码与原密码相同，请更换";
            case PASSWORD_CODE_REQUIRED -> "请验证当前绑定的手机号";
            case PASSWORD_CREDENTIALS_INVALID -> "手机号或密码错误";
            case PASSWORD_TRY_LATER -> "尝试次数过多，请稍后再试";
            case SESSION_IS_CURRENT -> "本机请在设置里退出登录";
            case CLOSURE_CONDITIONS_UNMET -> "还有未满足的注销条件";
            case CLOSURE_ALREADY_PENDING -> "注销申请已在处理中";
            case CLOSURE_NOT_PENDING -> "没有处理中的注销申请";
            case EXPORT_IN_PROGRESS -> "已有一份导出正在生成";
            case EXPORT_NOT_READY -> "副本还没生成或已过期";
            case EXPORT_UNAVAILABLE -> "导出文件存储暂不可用";
            case ENTERPRISE_ADMIN_REQUIRED -> "只有企业管理员可以操作";
            case ENTERPRISE_CREDIT_CODE_TAKEN -> "平台已有匹配的机构档案，请由采购管理员邀请加入，或联系平台运营核实";
            case ENTERPRISE_LIMIT -> "最多加入 5 家企业";
            case ENTERPRISE_MEMBER_LIMIT -> "企业成员已满 50 人";
            case ENTERPRISE_LAST_ADMIN -> "企业至少要保留一名管理员";
            case ENTERPRISE_ALREADY_MEMBER -> "已经是这家企业的成员";
            case INVITATION_EXPIRED -> "邀请已过期，请让邀请人重新发送";
            case INVITATION_NOT_PENDING -> "这条邀请已处理";
            case IDEMPOTENCY_CONFLICT -> "幂等键已用于不同请求";
        };
        return ResponseEntity.status(error.status()).body(new ApiError(code, message, traceId(request)));
    }

    private String traceId(HttpServletRequest request) {
        String requestId = request.getHeader("X-Request-Id");
        return requestId == null || requestId.isBlank() ? UUID.randomUUID().toString() : requestId;
    }
}
