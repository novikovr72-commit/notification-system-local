package com.notificationbuilder;

import org.slf4j.bridge.SLF4JBridgeHandler;
import org.springframework.context.ApplicationListener;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Снимаем jul-to-slf4j-мост с корневого JUL-логгера после поднятия контекста: иначе при ошибках
 * в цепочке Tomcat (JUL) → SLF4J → Logback на части JDK срабатывает packaging data и падает
 * {@code ClassPackagingData}, обрывая обработку запроса (API «молчит», фронт зависает).
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE)
public class NotificationBuilderJulLoggingTuning implements ApplicationListener<ContextRefreshedEvent> {

    private volatile boolean done;

    @Override
    public void onApplicationEvent(ContextRefreshedEvent event) {
        if (done) {
            return;
        }
        synchronized (this) {
            if (done) {
                return;
            }
            SLF4JBridgeHandler.uninstall();
            done = true;
        }
    }
}
