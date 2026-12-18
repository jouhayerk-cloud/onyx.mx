-- Delta sync (src/lib/database.ts startup pull and src/lib/syncEngine.ts) only pulls rows whose
-- updated_at moved past the device's checkpoint. These tables had no trigger, so a write that
-- did not set updated_at itself never reached other devices. Uses the existing helper function.
-- Not applied yet: needs Ramses's OK (18 Dec 2026).
drop trigger if exists set_updated_at on public.inventory;
create trigger set_updated_at before update on public.inventory
    for each row execute function public.update_updated_at_column();

drop trigger if exists set_updated_at on public.production;
create trigger set_updated_at before update on public.production
    for each row execute function public.update_updated_at_column();

drop trigger if exists set_updated_at on public.finance;
create trigger set_updated_at before update on public.finance
    for each row execute function public.update_updated_at_column();

drop trigger if exists set_updated_at on public.logistics;
create trigger set_updated_at before update on public.logistics
    for each row execute function public.update_updated_at_column();

drop trigger if exists set_updated_at on public.shipments;
create trigger set_updated_at before update on public.shipments
    for each row execute function public.update_updated_at_column();
