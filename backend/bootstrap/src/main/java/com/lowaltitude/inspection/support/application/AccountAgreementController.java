package com.lowaltitude.inspection.support.application;

import com.lowaltitude.inspection.application.reservation.PublishedReservationAgreements;
import com.lowaltitude.inspection.identity.application.account.SignedInAccount;
import com.lowaltitude.inspection.support.infrastructure.persistence.AgreementMapper.Consent;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/account/agreement-consent")
public final class AccountAgreementController {
    private final PublishedReservationAgreements agreements;

    public AccountAgreementController(PublishedReservationAgreements agreements) {
        this.agreements = agreements;
    }

    @GetMapping
    public ResponseEntity<Consent> status(Authentication authentication) {
        var consent = agreements.status(SignedInAccount.of(authentication).subjectId());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(consent);
    }

    @PutMapping
    public ResponseEntity<Consent> accept(Authentication authentication, @RequestBody Versions versions) {
        var consent = agreements.accept(SignedInAccount.of(authentication).subjectId(),
                versions.userAgreementVersion(), versions.privacyPolicyVersion(), versions.childPrivacyRulesVersion());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(consent);
    }

    public record Versions(String userAgreementVersion, String privacyPolicyVersion, String childPrivacyRulesVersion) {}
}
