package com.notificationbuilder.backend.notification;

import java.util.LinkedHashSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Маркеры вида {@code {{CODE}}} в теме и теле канала шаблона. */
public final class NotificationChannelTemplateParameterNames {

    private static final Pattern TOKEN = Pattern.compile("\\{\\{([^{}]+)}}");

    private NotificationChannelTemplateParameterNames() {}

    /**
     * Собирает уникальные имена параметров в порядке первого вхождения (после {@link String#trim}).
     */
    public static LinkedHashSet<String> collectFromTexts(String... texts) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (texts == null) {
            return out;
        }
        for (String t : texts) {
            if (t == null || t.isEmpty()) {
                continue;
            }
            Matcher m = TOKEN.matcher(t);
            while (m.find()) {
                String name = m.group(1).trim();
                if (!name.isEmpty()) {
                    out.add(name);
                }
            }
        }
        return out;
    }
}
