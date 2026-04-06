package com.notification.worker;

import com.notificationbuilder.backend.notification.NotificationWorkerEffectiveEnabled;
import org.springframework.boot.autoconfigure.condition.ConditionMessage;
import org.springframework.boot.autoconfigure.condition.ConditionOutcome;
import org.springframework.boot.autoconfigure.condition.SpringBootCondition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.core.env.Environment;
import org.springframework.core.type.AnnotatedTypeMetadata;

/**
 * Воркер включается при {@code app.notification.worker.enabled=true} или
 * {@code app.notification.worker.effective-enabled=true} (из EnvironmentPostProcessor + JSON).
 * <p>Отдельный {@link SpringBootCondition} вместо {@code AnyNestedCondition}: вложенные классы
 * условий на практике не всегда стабильно подхватываются, из‑за этого автоконфиг мог не загружаться.
 */
public final class NotificationWorkerActivationCondition extends SpringBootCondition {

    @Override
    public ConditionOutcome getMatchOutcome(ConditionContext context, AnnotatedTypeMetadata metadata) {
        Environment env = context.getEnvironment();
        String listenerRaw = env.getProperty("app.notification.worker.kafka-listener-effective-active");
        if (listenerRaw != null && !listenerRaw.isBlank()) {
            if (Boolean.parseBoolean(listenerRaw.trim())) {
                return ConditionOutcome.match(
                    ConditionMessage.of(
                        "notification worker: Kafka listener active (app.notification.worker.kafka-listener-effective-active)"));
            }
            return ConditionOutcome.noMatch(
                ConditionMessage.of(
                    "notification worker: Kafka listener inactive (app.notification.worker.kafka-listener-effective-active=false)"));
        }
        if (NotificationWorkerEffectiveEnabled.isOn(env)) {
            return ConditionOutcome.match(
                ConditionMessage.of("notification worker: fallback match по app.notification.worker.enabled"));
        }
        return ConditionOutcome.noMatch(ConditionMessage.of("notification worker: выключен (нет overlay kafka-listener)"));
    }
}
