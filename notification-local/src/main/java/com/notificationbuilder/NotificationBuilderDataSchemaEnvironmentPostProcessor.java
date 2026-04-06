package com.notificationbuilder;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.MutablePropertySources;

/**
 * В fat-jar NB на classpath есть {@code application.yml} из зависимости {@code backend} с {@code notification}/{@code ai_}.
 * Он перекрывает значения из зависимых jar после слияния конфигов. Вставляем источник свойств сразу после
 * {@code commandLineArgs}, чтобы по умолчанию приложение писало в {@code sp_notification.sp_*}, не ломая override из CLI.
 */
public final class NotificationBuilderDataSchemaEnvironmentPostProcessor implements EnvironmentPostProcessor {

    private static final String APP_NAME = "notification-local";
    private static final String SOURCE_NAME = "notificationBuilderDataSchema";
    private static final String COMMAND_LINE_SOURCE = "commandLineArgs";

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (!APP_NAME.equals(environment.getProperty("spring.application.name"))) {
            return;
        }
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("app.notification.data.schema", "sp_notification");
        map.put("app.notification.data.table-prefix", "sp_");

        MutablePropertySources sources = environment.getPropertySources();
        MapPropertySource source = new MapPropertySource(SOURCE_NAME, map);
        if (sources.contains(COMMAND_LINE_SOURCE)) {
            sources.addAfter(COMMAND_LINE_SOURCE, source);
        } else {
            sources.addFirst(source);
        }
    }
}
