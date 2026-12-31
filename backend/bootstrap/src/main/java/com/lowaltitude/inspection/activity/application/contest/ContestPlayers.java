package com.lowaltitude.inspection.activity.application.contest;

import static com.lowaltitude.inspection.activity.application.contest.ContestRules.*;
import static com.lowaltitude.inspection.activity.application.contest.ContestRules.Error.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.util.*;

final class ContestPlayers {
    private ContestPlayers(){}

    static String option(JsonNode options,JsonNode value) {
        if(options.isEmpty()) return "";
        String name=text(value,32,true);
        INVALID.check(contains(options,name));
        return name;
    }
    static boolean contains(JsonNode options,String name) {
        for(var option:options)if(option.asText().equals(name))return true;
        return false;
    }
    static ObjectNode player(JsonNode fields,JsonNode input,boolean offline) {
        var person=JSON.createObjectNode().put("teacher","").put("school","");
        var extra=person.putObject("extra");
        for(var f:fields) {
            String key=f.asText();
            switch(key){
                case "姓名" -> person.put("name",text(input.path("name"),20,true));
                case "学校" -> person.put("school",text(input.path("school"),40,true));
                case "指导老师" -> person.put("teacher",text(input.path("teacher"),20,true));
                default -> {
                    if(!offline) {
                        String value=text(input.path("extra").path(key),80,true);
                        INVALID.check(!value.matches(".*[0-9]{11,}.*"));
                        extra.put(key,value);
                    }
                }
            }
        }
        if(!offline)person.put("minor",input.path("minor").isBoolean() && input.path("minor").asBoolean());
        return person;
    }
    static ArrayNode roster(ObjectNode event,JsonNode body) {
        JsonNode people=body.path("members");
        INVALID.check(people.isArray() && people.size()==event.get("size").intValue());
        CONSENT.check(body.path("consent").isBoolean() && body.path("consent").asBoolean());
        ArrayNode result=JSON.createArrayNode();
        var seen=new HashSet<String>();
        for(JsonNode p:people) {
            var row=player(event.get("fields"),p,false);
            CONSENT.check(!row.path("minor").asBoolean() || BooleanNode.TRUE.equals(body.path("guardianConfirmed")));
            DUPLICATE.check(seen.add(key(row)));
            result.add(row);
        }
        return result;
    }
    static String key(JsonNode row) {
        return List.of("name","school","teacher").stream().map(k->row.path(k).asText().strip().toLowerCase(Locale.ROOT))
                .collect(java.util.stream.Collectors.joining("\n"));
    }
    static ArrayNode present(JsonNode input,int count) {
        PROOF.check(input.isArray() && !input.isEmpty() && input.size()<=count);
        var seen=new TreeSet<Integer>();
        for(var n:input)PROOF.check(seen.add(integer(n,0,count-1)));
        return JSON.valueToTree(seen);
    }
}
