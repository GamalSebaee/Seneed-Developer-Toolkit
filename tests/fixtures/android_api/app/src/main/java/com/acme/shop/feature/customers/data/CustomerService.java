package com.acme.shop.feature.customers.data;

import java.util.List;
import retrofit2.Call;
import retrofit2.http.GET;
import retrofit2.http.Header;
import retrofit2.http.Query;

public interface CustomerService {
    @GET("api/v1/customers")
    Call<List<CustomerDto>> listCustomers(@Header("Authorization") String auth, @Query("search") String search);
}
