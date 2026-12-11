package com.example.shop.components;

import com.example.shop.model.Customer;
import com.example.shop.model.Product;
import com.webobjects.appserver.WOActionResults;
import com.webobjects.appserver.WOContext;
import com.webobjects.foundation.NSArray;

import er.extensions.components.ERXComponent;

public class Main extends ERXComponent {
    public Customer customer;
    public Product currentProduct;
    public String searchText;

    public Main(WOContext context) {
        super(context);
    }

    public String shopName() {
        return "Demo Shop";
    }

    public boolean isOpen() {
        return true;
    }

    public NSArray<Product> products() {
        return Product.fetchAllProducts(session().defaultEditingContext());
    }

    public WOActionResults search() {
        return null;
    }

    public WOActionResults showCart() {
        return pageWithName(Main.class);
    }
}
