-- Migration: Grant least-privilege SELECT on mobile social counter tables to service_role
-- Reason: PostgREST embedded counts `reactions(count), comments(count)` on `public.sightings`
-- require explicit SELECT privilege for `service_role` on tables created outside default grants.

GRANT SELECT ON TABLE public.reactions, public.comments TO service_role;
