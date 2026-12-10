package com.lowaltitude.inspection.identity.application;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.lowaltitude.inspection.identity.infrastructure.persistence.ProcurementMapper;
import com.lowaltitude.inspection.ops.OpsContractChecker;
import com.lowaltitude.inspection.ops.OpsTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

class OpsProcurementControllerTest {
    private static final UUID ORG = UUID.randomUUID();
    private static final String PATH = "/api/v1/ops/organizations/" + ORG;
    private final OpsProcurementService service = mock(OpsProcurementService.class);
    private final MockMvc mvc = OpsTestSupport.mockMvc(new OpsProcurementController(OpsTestSupport.actors(), service));

    @Test
    void supportCannotReadTheRosterChangeMembersOrEnableOperations() throws Exception {
        mvc.perform(get(PATH + "/procurement").principal(OpsTestSupport.support())).andExpect(status().isForbidden());
        mvc.perform(delete(PATH + "/procurement/members/" + UUID.randomUUID()).principal(OpsTestSupport.support()))
                .andExpect(status().isForbidden());
        mvc.perform(post(PATH + "/operating").principal(OpsTestSupport.support())).andExpect(status().isForbidden());
        verifyNoInteractions(service);
    }

    @Test
    void grantsOnTheExistingOrgAndReturnsCredentialsWithoutCaching() throws Exception {
        var actor = new OrganizationOnboardingService.Operator(OpsTestSupport.OPERATOR_ID, OpsTestSupport.OPERATOR_NAME);
        var input = new OpsProcurementService.AccountInput("buyer-new", true, "采购员");
        var member = new ProcurementMapper.Member(UUID.randomUUID(), "buyer-new", "采购员", "MEMBER");
        var view = new OpsProcurementService.View(true, true, "90000000000000000X", List.of(member));
        when(service.add(ORG, input, "MEMBER", actor)).thenReturn(new OpsProcurementService.GrantResult(view, "Initial123"));
        mvc.perform(post(PATH + "/procurement/members").principal(OpsTestSupport.operator())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"loginName":"buyer-new","createAccount":true,"displayName":"采购员","role":"MEMBER"}
                                """))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.procurement.members[0].role").value("MEMBER"))
                .andExpect(jsonPath("$.initialPassword").value("Initial123"));
    }

    @Test
    void operationsAndFieldsMatchThePublishedContract() {
        new OpsContractChecker("openapi-ops-procurement.yaml", OpsProcurementController.class)
                .response("Procurement", OpsProcurementService.View.class)
                .response("Member", ProcurementMapper.Member.class)
                .response("GrantResult", OpsProcurementService.GrantResult.class)
                .request("OpenRequest", OpsProcurementController.OpenRequest.class, "creditCode", "loginName", "createAccount")
                .request("MemberRequest", OpsProcurementController.MemberRequest.class, "loginName", "createAccount", "role")
                .request("RoleRequest", OpsProcurementController.RoleRequest.class, "role")
                .verifyAll("1.0.0");
    }
}
