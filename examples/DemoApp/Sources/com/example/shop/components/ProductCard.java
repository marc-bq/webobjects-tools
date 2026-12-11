package com.example.shop.components;

import com.example.shop.model.Product;
import com.webobjects.appserver.WOContext;

import er.extensions.components.ERXComponent;

public class ProductCard extends ERXComponent {
    public Product product;
    public boolean showPrice;
    public boolean compact;

    public ProductCard(WOContext context) {
        super(context);
    }
}
