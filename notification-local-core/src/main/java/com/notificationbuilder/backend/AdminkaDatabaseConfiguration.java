package com.notificationbuilder.backend;

import javax.sql.DataSource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@Configuration
@ConditionalOnProperty(name = "app.nb.standalone-datasource", havingValue = "false", matchIfMissing = true)
public class AdminkaDatabaseConfiguration {

    @Bean
    public DataSource dataSource(AdminkaDatabaseProfilesService profilesService) {
        DriverManagerDataSource dataSource = new DriverManagerDataSource();
        dataSource.setDriverClassName("org.postgresql.Driver");
        profilesService.attachMutableDataSource(dataSource);
        return dataSource;
    }
}
