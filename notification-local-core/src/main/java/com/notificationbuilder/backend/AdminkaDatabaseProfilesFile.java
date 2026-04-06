package com.notificationbuilder.backend;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.ArrayList;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public class AdminkaDatabaseProfilesFile {

    private int version = 1;
    private String activeProfileId = "";
    private List<AdminkaDatabaseProfile> profiles = new ArrayList<>();

    public int getVersion() {
        return version;
    }

    public void setVersion(int version) {
        this.version = version;
    }

    public String getActiveProfileId() {
        return activeProfileId;
    }

    public void setActiveProfileId(String activeProfileId) {
        this.activeProfileId = activeProfileId == null ? "" : activeProfileId;
    }

    public List<AdminkaDatabaseProfile> getProfiles() {
        return profiles;
    }

    public void setProfiles(List<AdminkaDatabaseProfile> profiles) {
        this.profiles = profiles != null ? profiles : new ArrayList<>();
    }
}
