package com.lowaltitude.inspection.bootstrap.infrastructure.tencent;

/** 调腾讯云接口失败：连不上、超时、不是 200、签名被拒、接口返回 Error。消息里只有错误码和状态，没有请求内容和密钥。 */
public final class TencentCloudException extends RuntimeException {

    private final String code;

    public TencentCloudException(String code, String message) {
        super(message);
        this.code = code;
    }

    public TencentCloudException(String code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    /** 腾讯云的错误码（如 AuthFailure.SignatureFailure），本地失败时是 HTTP_xxx、TIMEOUT、IO、UNREADABLE。 */
    public String code() {
        return code;
    }
}
