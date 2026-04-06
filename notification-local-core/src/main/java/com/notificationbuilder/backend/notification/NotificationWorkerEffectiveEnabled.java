package com.notificationbuilder.backend.notification;

import org.springframework.core.env.Environment;

/**
 * Согласовано с {@code NotificationWorkerEnvironmentPostProcessor} и условием автоконфига воркера:
 * при наличии {@code app.notification.worker.effective-enabled} решает только оно, иначе — YAML
 * {@code app.notification.worker.enabled}.
 */
public final class NotificationWorkerEffectiveEnabled {

    private NotificationWorkerEffectiveEnabled() {}

    public static boolean isOn(Environment env) {
        if (env == null) {
            return false;
        }
        String effRaw = env.getProperty("app.notification.worker.effective-enabled");
        if (effRaw != null && !effRaw.isBlank()) {
            String eff = effRaw.trim();
            return "true".equalsIgnoreCase(eff) || "1".equals(eff) || "yes".equalsIgnoreCase(eff);
        }
        return Boolean.TRUE.equals(env.getProperty("app.notification.worker.enabled", Boolean.class, false));
    }
}
