package com.lowaltitude.inspection.identity.infrastructure.persistence;

import java.util.Optional;
import java.util.UUID;

import com.lowaltitude.inspection.identity.domain.IdentityProfile;
import com.lowaltitude.inspection.identity.domain.IdentityProfilePort;
import com.lowaltitude.inspection.identity.domain.PersonalCustomerOrganization;

public final class PostgresIdentityProfileAdapter implements IdentityProfilePort {

    private final IdentityProfileReader reader;

    public PostgresIdentityProfileAdapter(IdentityProfileReader reader) {
        this.reader = reader;
    }

    @Override
    public Optional<IdentityProfile> findProfile(UUID subjectId) {
        if (subjectId == null) {
            return Optional.empty();
        }
        return reader.findActiveProfileById(subjectId)
                .map(row -> {
                    // 手机号注册建的“个人客户机构”只是归属用的默认机构，不是企业身份：
                    // 资料里不带它，业务模块（询价、需求、租赁、服务订单）据此判为“个人”。
                    boolean personal = PersonalCustomerOrganization.isPersonal(row.organizationCode());
                    return new IdentityProfile(
                            row.subjectId(),
                            row.displayName(),
                            personal ? null : blankToNull(row.organizationName()),
                            personal ? null : blankToNull(row.organizationType()));
                });
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
