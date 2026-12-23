-- Restrict full vendor names in public.settings to finance-authorized roles only.
-- ClientViewer, Vendor and Client accounts must never read key = 'vendor_names'.
DROP POLICY IF EXISTS "settings: staff read" ON public.settings;

CREATE POLICY "settings: staff read" ON public.settings
    FOR SELECT TO authenticated
    USING (
        public.get_my_app_role() IS NOT NULL
        AND (
            key <> 'vendor_names'
            OR public.get_my_app_role() = ANY (ARRAY['Developer','Admin','ClientBoss','ClientAccounting'])
        )
    );
