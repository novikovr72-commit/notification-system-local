package com.notificationbuilder.backend;

import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * DataSource только из {@code spring.datasource.*} (Notification Builder / воркер без цепочки adminka-профилей).
 */
@Configuration
@ConditionalOnProperty(name = "app.nb.standalone-datasource", havingValue = "true")
public class NbStandaloneDataSourceConfiguration {

    @Bean
    public DataSource dataSource(DataSourceProperties properties) {
        return properties.initializeDataSourceBuilder().build();
    }
}
