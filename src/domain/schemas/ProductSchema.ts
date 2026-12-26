import { z } from "zod";
import { ProductStatus } from "@prisma/client";

export const ProductImageSchema = z.object({
    url: z.string().min(1, "有一張圖片還沒放上去"),
    alt: z.string().optional(),
    sortOrder: z.number().int().default(0),
    isPrimary: z.boolean().default(false),
});

export const ProductVariantSchema = z.object({
    type: z.string().min(1, "有一個款式還沒填類型"),
    value: z.string().min(1, "有一個款式還沒填內容"),
    priceAdj: z.number().int().default(0),
});

export const ProductSpecSchema = z.object({
    label: z.string().min(1, "有一項規格還沒填名稱"),
    value: z.string().min(1, "有一項規格還沒填內容"),
    sortOrder: z.number().int().default(0),
});

export const ProductSchema = z.object({
    name: z.string().min(1, "商品名稱還沒填"),
    slug: z.string().min(1, "網址名稱還沒填"),
    slogan: z.string().optional(),
    shortDescription: z.string().optional(),
    description: z.string().default(""),
    price: z.number().min(0, "價格不能是負的"),
    currency: z.string().default("TWD"),
    status: z.nativeEnum(ProductStatus).default(ProductStatus.DRAFT),
    images: z.array(ProductImageSchema).optional(),
    variants: z.array(ProductVariantSchema).optional(),
    specs: z.array(ProductSpecSchema).optional(),
});

export const CreateProductSchema = ProductSchema;
export const UpdateProductSchema = ProductSchema.partial().extend({
    id: z.string().min(1),
});

export type CreateProductInput = z.infer<typeof CreateProductSchema>;
export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;
