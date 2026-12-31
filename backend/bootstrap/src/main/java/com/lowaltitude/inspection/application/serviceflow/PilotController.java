package com.lowaltitude.inspection.application.serviceflow;

import static com.lowaltitude.inspection.application.serviceflow.InspectionPlanController.currentSubject;
import static com.lowaltitude.inspection.application.serviceflow.InspectionPlanController.parseIfMatch;

import com.lowaltitude.inspection.bootstrap.api.ApiError;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(prefix = "spring.datasource", name = "url")
@RequestMapping("/api/v1")
public class PilotController {
    private static final String TASK = "/pilot/inspection/tasks";
    private static final String ORDER = "/provider/inspection/service-orders/{orderId}";
    private final PilotAccounts accounts;
    private final PilotTasks tasks;
    private final PilotTaskFeed feed;
    private final PilotReminders inbox;
    private final FlightTasks flights;
    private static final String FLIGHTS = "/provider/service-orders/{orderId}/flight-tasks";
    private static final String PILOT_FLIGHT = "/pilot/service-order/tasks/{id}";

    PilotController(PilotAccounts accounts, PilotTasks tasks, PilotTaskFeed feed, FlightTasks flights, PilotReminders inbox) {
        this.accounts = accounts;
        this.tasks = tasks;
        this.feed = feed;
        this.inbox = inbox;
        this.flights = flights;
    }

    private static String requestId(String input) {
        if (input != null && input.length() > 80) throw new PlanValidationException();
        return InspectionPlanController.requestId(input);
    }

    record Items<T>(List<T> items) {}

    record Assignment(UUID pilotId) {}

    record Status(String status) {}

    record Password(String currentPassword, String newPassword) {}

    @GetMapping("/provider/pilots")
    Items<PilotAccounts.Profile> roster(Authentication auth) {
        return new Items<>(accounts.list(currentSubject(auth)));
    }

    @PostMapping("/provider/pilots")
    ResponseEntity<PilotAccounts.Created> create(
            Authentication auth,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestBody PilotAccounts.Input input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return ResponseEntity.status(201)
                .cacheControl(CacheControl.noStore())
                .body(accounts.create(currentSubject(auth), key, input, requestId(req)));
    }

    @PutMapping("/provider/pilots/{id}")
    PilotAccounts.Profile edit(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestBody PilotAccounts.Input input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return accounts.edit(
                currentSubject(auth), id, key, parseIfMatch(tag), input, requestId(req));
    }

    @DeleteMapping("/provider/pilots/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        accounts.delete(currentSubject(auth), id, key, parseIfMatch(tag), requestId(req));
    }

    @PutMapping("/provider/pilots/{id}/status")
    PilotAccounts.Profile status(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestBody Status input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return accounts.changeStatus(
                currentSubject(auth), id, key, parseIfMatch(tag), input.status(), requestId(req));
    }

    @GetMapping("/pilot/me")
    PilotAccounts.Profile me(Authentication auth) {
        return accounts.me(currentSubject(auth));
    }

    @PostMapping("/provider/pilots/{id}/reset-password")
    ResponseEntity<PilotAccounts.Created> reset(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(
                        accounts.reset(
                                currentSubject(auth), id, key, parseIfMatch(tag), requestId(req)));
    }

    @PutMapping("/pilot/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void password(
            Authentication auth,
            @RequestBody Password input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        accounts.password(
                currentSubject(auth), input.currentPassword(), input.newPassword(), requestId(req));
    }

    @GetMapping("/pilot/tasks")
    PilotTasks.Page feed(
            Authentication auth,
            @RequestParam(defaultValue = "HALL") String scope,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize) {
        return feed.list(currentSubject(auth), scope, status, page, pageSize);
    }

    @GetMapping(TASK)
    PilotTasks.Page list(
            Authentication auth,
            @RequestParam(defaultValue = "HALL") String scope,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize) {
        return tasks.list(currentSubject(auth), scope, status, page, pageSize);
    }

    @GetMapping(TASK + "/{id}")
    ResponseEntity<PilotTasks.Task> task(Authentication auth, @PathVariable UUID id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(tasks.detail(currentSubject(auth), id));
    }

    @PostMapping(TASK + "/{id}/contact-access")
    ResponseEntity<Map<String, String>> contact(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(
                        Map.of(
                                "contactMobile",
                                tasks.contact(currentSubject(auth), id, requestId(req))));
    }

    @PostMapping(TASK + "/{id}/claim")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void claim(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        tasks.claim(currentSubject(auth), id, key, parseIfMatch(tag), false, requestId(req));
    }

    @PostMapping(TASK + "/{id}/release")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void release(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        tasks.claim(currentSubject(auth), id, key, parseIfMatch(tag), true, requestId(req));
    }

    @PostMapping(TASK + "/{id}/progress-events")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void progress(
            Authentication auth,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestBody PilotTasks.Progress input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        tasks.progress(currentSubject(auth), id, key, parseIfMatch(tag), input, requestId(req));
    }

    @GetMapping("/pilot/reminders")
    ResponseEntity<PilotReminders.Page> reminders(
            Authentication auth,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "100") int pageSize) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(inbox.list(currentSubject(auth), unreadOnly, page, pageSize));
    }

    @GetMapping("/pilot/reminders/unread-count")
    ResponseEntity<PilotReminders.Counts> unreadCount(Authentication auth) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(inbox.counts(currentSubject(auth)));
    }

    @PutMapping("/pilot/reminders/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void readReminder(Authentication auth, @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key) {
        inbox.markRead(currentSubject(auth), id, key);
    }

    @PutMapping("/pilot/reminders/read-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void readAllReminders(Authentication auth, @RequestHeader("Idempotency-Key") UUID key) {
        inbox.markRead(currentSubject(auth), null, key);
    }

    @GetMapping(ORDER + "/visit-pilots")
    Items<PilotTasks.Binding> bindings(Authentication auth, @PathVariable UUID orderId) {
        return new Items<>(tasks.bindings(currentSubject(auth), orderId));
    }

    @PutMapping(ORDER + "/visits/{id}/pilot")
    PilotTasks.Binding assign(
            Authentication auth,
            @PathVariable UUID orderId,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestBody Assignment input,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        if (input.pilotId() == null) throw new PlanValidationException();
        return tasks.assign(
                currentSubject(auth),
                orderId,
                id,
                input.pilotId(),
                key,
                parseIfMatch(tag),
                requestId(req));
    }

    @DeleteMapping(ORDER + "/visits/{id}/pilot")
    PilotTasks.Binding recall(
            Authentication auth,
            @PathVariable UUID orderId,
            @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag,
            @RequestHeader(name = "X-Request-Id", required = false) String req) {
        return tasks.assign(
                currentSubject(auth), orderId, id, null, key, parseIfMatch(tag), requestId(req));
    }

    @GetMapping(FLIGHTS)
    Items<FlightTasks.FlightTask> flightList(Authentication auth, @PathVariable UUID orderId) {
        return new Items<>(flights.list(currentSubject(auth), orderId));
    }

    @PostMapping(FLIGHTS)
    @ResponseStatus(HttpStatus.CREATED)
    FlightTasks.FlightTask publishFlight(Authentication auth, @PathVariable UUID orderId,
            @RequestHeader("Idempotency-Key") UUID key, @RequestBody FlightTasks.Publish body) {
        return flights.publish(currentSubject(auth), orderId, key, body);
    }

    @PutMapping(FLIGHTS + "/{id}/pilot")
    FlightTasks.FlightTask assignFlight(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String tag,
            @RequestBody Assignment input) {
        if (input.pilotId() == null) throw new PlanValidationException();
        return flights.assign(currentSubject(auth), orderId, id, input.pilotId(), parseIfMatch(tag), key);
    }

    @DeleteMapping(FLIGHTS + "/{id}/pilot")
    FlightTasks.FlightTask recallFlight(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String tag) {
        return flights.assign(currentSubject(auth), orderId, id, null, parseIfMatch(tag), key);
    }

    @DeleteMapping(FLIGHTS + "/{id}")
    FlightTasks.FlightTask withdrawFlight(Authentication auth, @PathVariable UUID orderId, @PathVariable UUID id,
            @RequestHeader("Idempotency-Key") UUID key, @RequestHeader("If-Match") String tag) {
        return flights.withdraw(currentSubject(auth), orderId, id, parseIfMatch(tag), key);
    }

    @GetMapping(PILOT_FLIGHT)
    ResponseEntity<PilotTasks.Task> flightDetail(Authentication auth, @PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(flights.detail(currentSubject(auth), id));
    }

    @PostMapping(PILOT_FLIGHT + "/claim")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void claimFlight(Authentication auth, @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag) {
        flights.claim(currentSubject(auth), id, parseIfMatch(tag), key, false);
    }

    @PostMapping(PILOT_FLIGHT + "/release")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void releaseFlight(Authentication auth, @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag) {
        flights.claim(currentSubject(auth), id, parseIfMatch(tag), key, true);
    }

    @PostMapping(PILOT_FLIGHT + "/progress-events")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void flightProgress(Authentication auth, @PathVariable UUID id, @RequestHeader("Idempotency-Key") UUID key,
            @RequestHeader("If-Match") String tag, @RequestBody PilotTasks.Progress body) {
        flights.progress(currentSubject(auth), id, parseIfMatch(tag), key, body);
    }

    @ExceptionHandler(PilotProblem.class)
    ResponseEntity<ApiError> problem(PilotProblem error, HttpServletRequest request) {
        return ResponseEntity.status(error.status)
                .body(
                        new ApiError(
                                error.code,
                                error.getMessage(),
                                requestId(request.getHeader("X-Request-Id"))));
    }
}

final class PilotProblem extends RuntimeException {
    final HttpStatus status;
    final String code;

    private PilotProblem(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    static PilotProblem conflict(String message) {
        return new PilotProblem(HttpStatus.CONFLICT, "PILOT_STATE_CONFLICT", message);
    }

    static PilotProblem invalid(String message) {
        return new PilotProblem(HttpStatus.BAD_REQUEST, "COMMON_INVALID_ARGUMENT", message);
    }
}
