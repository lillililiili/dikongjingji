package com.lowaltitude.inspection.bootstrap.security;

/** 使用微信小程序 getPhoneNumber 返回的 phoneCode 换取已核验的大陆手机号。 */
public interface WechatMiniAppPhoneResolver {
    String resolvePhoneNumber(String phoneCode);
}
