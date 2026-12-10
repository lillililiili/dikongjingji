package com.lowaltitude.inspection.account.application;

/** 新增或修改地址时提交的内容。省份由服务端按城市编码补上，客户端不用传；地图标点和标签为可选项。 */
public record AddressForm(
        String recipientName,
        String phone,
        String cityCode,
        String detail,
        Boolean isDefault,
        String locationName,
        Double latitude,
        Double longitude,
        String tag
) {
    public static AddressForm basic(
            String recipientName,
            String phone,
            String cityCode,
            String detail,
            Boolean isDefault
    ) {
        return new AddressForm(recipientName, phone, cityCode, detail, isDefault, null, null, null, null);
    }
}
