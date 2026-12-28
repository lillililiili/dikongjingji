package com.lowaltitude.inspection.platform.wechat;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class WechatScanControllerTest {
    private static final String PAGE = "https://shop.example.com/h5/";
    private final HttpClient client = mock(HttpClient.class);
    private final ObjectMapper json = new ObjectMapper();
    private final WechatScanTicket tickets = new WechatScanTicket("wx-test", "test-secret", json, client);
    private final WechatScanController api = new WechatScanController(tickets, PAGE);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(api).build();

    @SuppressWarnings("unchecked")
    private HttpResponse<String> reply(String body) {
        HttpResponse<String> result = mock(HttpResponse.class);
        when(result.statusCode()).thenReturn(200);
        when(result.body()).thenReturn(body);
        return result;
    }

    @Test
    void signsOnlyTheOriginalPageAndReusesTicket() throws Exception {
        var token = reply("{\"access_token\":\"temporary\"}");
        var ticket = reply("{\"errcode\":0,\"ticket\":\"fixture\",\"expires_in\":7200}");
        when(client.send(any(), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<String>>any()))
                .thenReturn(token).thenReturn(ticket);
        String url = PAGE + "?z=%2F&a=1";
        String response = mvc.perform(post("/api/v1/platform/wechat/js-sdk").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(new WechatScanController.Page(url))))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.appId").value("wx-test")).andReturn().getResponse().getContentAsString();
        var config = json.readValue(response, WechatScanController.Config.class);
        String fields = "jsapi_ticket=fixture&noncestr=" + config.nonceStr() + "&timestamp=" + config.timestamp() + "&url=" + url;
        assertThat(config.signature()).isEqualTo(HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-1").digest(fields.getBytes(StandardCharsets.UTF_8))));
        assertThat(response).doesNotContain("fixture", "temporary", "test-secret");
        assertThat(api.configure(new WechatScanController.Page(PAGE)).getBody().nonceStr()).isNotEqualTo(config.nonceStr());
        var calls = ArgumentCaptor.forClass(HttpRequest.class);
        verify(client, times(2)).send(calls.capture(), any());
        assertThat(calls.getAllValues()).extracting(call -> call.uri().getPath())
                .containsExactly("/cgi-bin/stable_token", "/cgi-bin/ticket/getticket");
    }

    @Test
    void refusesOtherPagesBeforeRequestingCredentials() throws Exception {
        for (String url : new String[]{null, "http://shop.example.com/h5/", PAGE + "#/route", PAGE + "other",
                "https://shop.example.com@evil.test/h5/", PAGE + "?a=%", PAGE + "?z=" + "x".repeat(2050)}) {
            assertThat(api.configure(new WechatScanController.Page(url)).getStatusCode().value()).isEqualTo(204);
        }
        assertThat(new WechatScanTicket("", "", json, client).current()).isNull();
        verifyNoInteractions(client);
    }

    @Test
    void unavailableProviderReturnsNoContentAndBacksOff() throws Exception {
        var failure = reply("{\"errcode\":40013}");
        when(client.send(any(), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<String>>any())).thenReturn(failure);
        for (int i = 0; i < 2; i++) {
            mvc.perform(post("/api/v1/platform/wechat/js-sdk").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"url\":\"" + PAGE + "\"}")).andExpect(status().isNoContent())
                    .andExpect(content().string(""));
        }
        verify(client).send(any(), any());
    }
}
