package com.acme.shop.feature.customers.data;

import com.google.gson.annotations.SerializedName;

public class CustomerDto {
    @SerializedName("id") private String id;
    @SerializedName("full_name") private String fullName;
    private String email;
    public static final String TYPE = "customer";
}
