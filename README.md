# RAJ Computer Center Sales and Management System

A starter full-stack application using Node.js, Express, SQLite, HTML, CSS and JavaScript.

## Included modules
- Admin/cashier login and role checks
- Dashboard totals
- POS checkout, discounts, payment methods, change calculation and printable receipt
- Product CRUD and inventory movement history
- Manual product image uploads stored in Supabase Storage (JPG/JPEG/PNG/WEBP, max 5 MB)
- Automatic stock deduction with transaction-safe checkout
- Sales history
- Computer service job records and status updates
- Customer records
- Expense records
- Date-filtered sales/profit report with CSV export
- User management and audit logs

## Requirements
- Node.js 18 or newer
- npm

## Run locally
1. Extract the ZIP.
2. Open a terminal inside the project folder.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

Default first-run account:
- Username: `admin`
- Password: `ChangeMe123!`

Change the default password before real use. Set environment variables using `.env.example` values (or your hosting provider's environment settings). The app reads `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and `SUPABASE_BUCKET`. For local `.env` support, install dotenv and add `require("dotenv").config()` at the top of `server.js`, or set environment variables in your shell.

## Product images (Supabase Storage)
Product images are uploaded manually from the Products & Inventory page (admin only) and stored in the Supabase Storage bucket named `product-images`. The public URL is saved on the matching product record.

Setup:
1. In the Supabase dashboard, create a **public** storage bucket named `product-images` (or run the `supabase/migrations/*_product_images.sql` migration).
2. Set `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (the project's `service_role` key) and `SUPABASE_BUCKET` in your environment and in the Vercel project settings.

Uploads are rejected when the service key is missing, so the feature stays inert until it is configured. Only images you upload are ever displayed — no images are downloaded or generated automatically. Products without an image show a "No Image" placeholder.

## Database
SQLite database file `computer-center.db` is created automatically in the project directory. Back up this file regularly. The database schema is initialized automatically at startup.

## Important production notes
This is a functional starter/MVP, not a certified accounting or tax/POS product. Before real business deployment:
- Use HTTPS and set secure session cookies behind your production proxy.
- Replace the default session store with a persistent production session store.
- Set a long random `SESSION_SECRET`.
- Add CSRF protection, rate limiting, password reset/email verification, and automated backups.
- Add tax/VAT and official receipt/invoice compliance based on current BIR requirements; the included printout is only a sales receipt template.
- Review user permissions and test backup/restore and concurrent sales.
- Configure database hosting and monitoring if deploying online.

## Notes
- The report's estimated profit is sales less recorded cost of goods sold and recorded expenses. It is an estimate based on stored purchase costs.
- Service jobs are tracked separately and are not currently included in sales totals or profit reports.
- This project intentionally uses SQLite for simple local setup. For multi-branch/cloud deployment, migrate to PostgreSQL or Supabase and configure persistent hosting.
