package com.lowaltitude.inspection.activity.application.contest;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.*;
import com.lowaltitude.inspection.ops.common.OpsError;
import com.lowaltitude.inspection.ops.common.OpsException;
import java.net.URI;
import java.util.*;

final class ContestRules {
    private ContestRules() {}
    static final ObjectMapper JSON = new ObjectMapper();

    enum Error implements OpsError {
        MISSING(404,"赛事、参赛记录或文件不可用"),
        INVALID(422,"请检查赛事配置、必填项和参赛信息"),
        FILE(422,"文件未授权或格式不支持，请重新上传"),
        LINK(422,"请使用经平台核验的 HTTPS 报道地址"),
        MODE(409,"专用报名仅允许在新建、免费、不候补且不限龄的赛事首次发布前开启"),
        FROZEN(409,"已有参赛记录，报名规则不可更改"),
        STALE(409,"资料已变化，请刷新后重试"),
        DUPLICATE(409,"本场已存在相同队名或参赛人，请核对已有报名"),
        CLOSED(409,"报名已截止、场次停售或剩余名额不足"),
        STATE(409,"当前状态或操作时间不允许此操作"),
        PROOF(422,"请核对签到时间、参赛码及实际到场人"),
        CONSENT(422,"请确认参赛须知和参赛人授权，未成年参赛须监护人确认");
        private final int status;
        private final String message;
        Error(int status,String message) { this.status=status; this.message=message; }
        public int httpStatus(){return status;}
        public String code(){return "CONTEST_"+name();}
        public String message(){return message;}
        void check(boolean ok){if (!ok) throw new OpsException(this);}
    }

    static ObjectNode parse(String s) {
        try { return (ObjectNode) JSON.readTree(s); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    static UUID id(JsonNode data,String key) {
        String raw=data.path(key).asText("");
        Error.INVALID.check(raw.matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"));
        return UUID.fromString(raw);
    }
    static String text(JsonNode value,int limit,boolean required) {
        Error.INVALID.check(value.isTextual() || (!required && (value.isMissingNode() || value.isNull())));
        String s=value.asText("").strip();
        Error.INVALID.check(s.length()<=limit && s.indexOf(0)<0 && (!required || !s.isBlank()));
        return s;
    }
    static int integer(JsonNode n,int min,int max) {
        Error.INVALID.check(n.isIntegralNumber() && n.canConvertToInt() && n.intValue()>=min && n.intValue()<=max);
        return n.intValue();
    }
    static ObjectNode defaults() {
        return parse("""
                {"size":1,"groups":["公开组"],"regions":[],"fields":["姓名","指导老师","学校"],
                 "awards":["一等奖","二等奖","三等奖"],"text":"","rules":"","pages":[],"pictures":[],"reports":[],
                 "review":true,"issuer":"","certEnabled":false,"background":"","layout":{},"dedicated":false}
                """);
    }
    static final List<String> FROZEN_FIELDS=List.of("size","review","groups","fields","regions","dedicated");
    private static final Set<String> RESERVED=Set.of("奖项","证书编号","领取码","__proto__","constructor","prototype");
    static final String FILES="/api/v1/contest-files/";

    static ObjectNode validate(JsonNode input,Set<String> hosts,Map<UUID,String> assets) {
        ObjectNode out=defaults();
        out.put("size",integer(input.path("size"),1,20));
        for(String key:List.of("review","certEnabled","dedicated")) {
            Error.INVALID.check(input.path(key).isBoolean());
            out.put(key,input.path(key).asBoolean());
        }
        for(String key:List.of("groups","regions","fields","awards")) {
            JsonNode list=input.path(key);
            Error.INVALID.check(list.isArray() && list.size()<=switch(key){case "fields"->10;case "regions"->60;default->30;});
            Set<String> names=new LinkedHashSet<>();
            for(JsonNode field:list) {
                String n=text(field,32,true);
                Error.INVALID.check(names.add(n));
                if(key.equals("fields")) Error.INVALID.check(!RESERVED.contains(n)
                        && !n.matches(".*(证件|身份证|电话|手机|微信|邮箱|地址|密码|证号|银行卡|联系方式).*"));
            }
            if(key.equals("fields")) Error.INVALID.check("姓名".equals(list.path(0).asText()));
            if(key.equals("awards")) Error.INVALID.check(!names.isEmpty() && !names.contains("未获奖"));
            out.set(key,JSON.valueToTree(names));
        }
        out.put("text",text(input.path("text"),6000,false));
        out.put("issuer",text(input.path("issuer"),90,false));
        out.put("rules",file(input.path("rules"),"application/pdf",assets,true));
        out.put("background",file(input.path("background"),"image/",assets,true));
        var pictures=out.putArray("pictures");
        Error.INVALID.check(input.path("pictures").isArray() && input.path("pictures").size()<=9);
        for(JsonNode pic:input.path("pictures")) pictures.add(file(pic,"image/",assets,false));
        var reports=out.putArray("reports");
        Error.INVALID.check(input.path("reports").isArray() && input.path("reports").size()<=20);
        for(JsonNode row:input.path("reports")) {
            Error.INVALID.check(row.isArray() && row.size()==3);
            String type=text(row.path(0),12,true), name=text(row.path(1),100,true);
            String url=switch(type) {
                case "图片" -> file(row.get(2),"image/",assets,false);
                case "视频" -> file(row.get(2),"video/",assets,false);
                case "链接","图文报道","公众号文章","赛场影像" -> external(text(row.get(2),1500,true),hosts);
                default -> throw new OpsException(Error.INVALID);
            };
            reports.addArray().add(type).add(name).add(url);
        }
        var layout=out.putObject("layout");
        Error.INVALID.check(input.path("layout").isObject());
        input.path("layout").fields().forEachRemaining(pair -> {
            Error.INVALID.check(Set.of("name","teacher","school","title","issuer","date","award").contains(pair.getKey()));
            JsonNode pos=pair.getValue();
            var point=layout.putObject(pair.getKey());
            for(String axis:List.of("x","y","size")) {
                JsonNode v=pos.path(axis);
                Error.INVALID.check(v.isNumber() && v.asDouble()>=(axis.equals("size")?12:0)
                        && v.asDouble()<=(axis.equals("size")?96:100));
                point.put(axis,v.asDouble());
            }
            Error.INVALID.check(pos.path("visible").isBoolean() && pos.path("color").asText().matches("#[A-Fa-f0-9]{6}"));
            point.put("visible",pos.path("visible").asBoolean()).put("color",pos.path("color").asText());
        });
        return out;
    }

    private static String file(JsonNode value,String type,Map<UUID,String> assets,boolean optional) {
        String url=text(value,120,!optional);
        if(optional && url.isEmpty())return "";
        Error.FILE.check(url.startsWith(FILES));
        try {
            UUID id=UUID.fromString(url.substring(FILES.length()));
            Error.FILE.check(url.equals(FILES+id) && type.equals(assets.getOrDefault(id,type)));
            assets.put(id,type);
            return url;
        } catch(IllegalArgumentException e){throw new OpsException(Error.FILE);}
    }

    static String external(String url,Set<String> hosts) {
        try {
            URI u=URI.create(url);
            Error.LINK.check("https".equals(u.getScheme()) && u.getHost()!=null && u.getUserInfo()==null
                    && u.getPort()==-1 && hosts.contains(u.getHost().toLowerCase(Locale.ROOT)));
            return u.toASCIIString();
        } catch(IllegalArgumentException e){throw new OpsException(Error.LINK);}
    }
}
