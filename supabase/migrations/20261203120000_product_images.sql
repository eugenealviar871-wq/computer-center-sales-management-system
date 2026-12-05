-- Product images: store the uploaded image URL on the product and create the
-- public Supabase Storage bucket used by POST /api/products/image.

alter table public.products
  add column if not exists image_url text not null default '';

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;
