package com.example.shop.model;

import java.math.BigDecimal;

import com.webobjects.eocontrol.EOEditingContext;
import com.webobjects.foundation.NSArray;

public class Product {
    public String name;
    public String description;
    public BigDecimal price;
    public Integer stock;

    public boolean isAvailable() {
        return stock != null && stock.intValue() > 0;
    }

    public static NSArray<Product> fetchAllProducts(EOEditingContext editingContext) {
        return NSArray.emptyArray();
    }
}
