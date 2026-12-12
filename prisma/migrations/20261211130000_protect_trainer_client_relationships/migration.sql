-- Prevent direct relationship writes from anon/authenticated; all mutations go through server-side Prisma (service role)
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."trainer_client_relationships" FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."trainer_client_relationships" FROM authenticated;
