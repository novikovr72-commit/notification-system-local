package com.notificationbuilder.backend.notification.runtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

class NotificationRegistrationRuleConditionEvaluatorTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void allConditions_requiresEveryPredicate() {
        String cond =
            """
            [
              {"attributeCode":"A","equals":"1"},
              {"attributeCode":"B","equals":"2"}
            ]
            """;
        Map<String, String> bagBoth = new HashMap<>(Map.of("A", "1", "B", "2"));
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, bagBoth, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> bagOne = new HashMap<>(Map.of("A", "1", "B", "0"));
        Assertions.assertFalse(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, bagOne, objectMapper.createObjectNode(), objectMapper));
    }

    @Test
    void anyCondition_requiresOnePredicate() {
        String cond =
            """
            [
              {"attributeCode":"A","equals":"x"},
              {"attributeCode":"B","equals":"y"}
            ]
            """;
        Map<String, String> bagFirst = new HashMap<>(Map.of("A", "x"));
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ANY_CONDITION", cond, bagFirst, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> bagSecond = new HashMap<>(Map.of("B", "y"));
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ANY_CONDITIONS", cond, bagSecond, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> bagNone = new HashMap<>(Map.of("A", "0", "B", "0"));
        Assertions.assertFalse(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ANY_CONDITION", cond, bagNone, objectMapper.createObjectNode(), objectMapper));
    }

    @Test
    void opNe_andIn_onAttributeBag() {
        String cond =
            """
            [
              {"attributeCode":"X","op":"NE","value":"0"},
              {"attributeCode":"Y","op":"IN","in":["a","b"]}
            ]
            """;
        Map<String, String> ok = new HashMap<>(Map.of("X", "9", "Y", "b"));
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, ok, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> bad = new HashMap<>(Map.of("X", "0", "Y", "b"));
        Assertions.assertFalse(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, bad, objectMapper.createObjectNode(), objectMapper));
    }

    @Test
    void opLike_andBetween_onPath() throws Exception {
        String cond =
            """
            [
              {"path":"$.name","op":"LIKE","value":"%o%"},
              {"path":"$.n","op":"BETWEEN","between":["2","5"]}
            ]
            """;
        var root = objectMapper.readTree("{\"name\":\"hello\",\"n\":3}");
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS",
                cond,
                Map.of(),
                root,
                objectMapper));
    }

    @Test
    void notLike_andNotIn_onAttributeBag() {
        String cond =
            """
            [
              {"attributeCode":"N","op":"NOT_LIKE","value":"%bad%"},
              {"attributeCode":"R","op":"NOT_IN","in":["x","y"]}
            ]
            """;
        Map<String, String> ok = new HashMap<>(Map.of("N", "hello", "R", "z"));
        Assertions.assertTrue(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, ok, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> badN = new HashMap<>(Map.of("N", "foo bad bar", "R", "z"));
        Assertions.assertFalse(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, badN, objectMapper.createObjectNode(), objectMapper));
        Map<String, String> badR = new HashMap<>(Map.of("N", "hello", "R", "x"));
        Assertions.assertFalse(
            NotificationRegistrationRuleConditionEvaluator.ruleMatches(
                "ALL_CONDITIONS", cond, badR, objectMapper.createObjectNode(), objectMapper));
    }

    @Test
    void normalizeOp_aliases() {
        Assertions.assertEquals("NE", NotificationRegistrationRuleConditionEvaluator.normalizeOp("<>"));
        Assertions.assertEquals("IS_NULL", NotificationRegistrationRuleConditionEvaluator.normalizeOp("IS NULL"));
        Assertions.assertEquals("EQ", NotificationRegistrationRuleConditionEvaluator.normalizeOp("="));
        Assertions.assertEquals("NOT_LIKE", NotificationRegistrationRuleConditionEvaluator.normalizeOp("NOT LIKE"));
        Assertions.assertEquals("NOT_IN", NotificationRegistrationRuleConditionEvaluator.normalizeOp("NOT IN"));
    }

    @Test
    void sqlLike_percentUnderscore() {
        Assertions.assertTrue(NotificationRegistrationRuleConditionEvaluator.sqlLike("abc", "a_c"));
        Assertions.assertFalse(NotificationRegistrationRuleConditionEvaluator.sqlLike("ab", "a_c"));
    }
}
