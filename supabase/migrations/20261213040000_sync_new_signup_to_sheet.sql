-- Push every new signup (web, iOS, android) into a Google Sheet for the
-- team to track. pg_net is async and the EXCEPTION block means a Sheets
-- outage can never block a real signup from completing. The
-- sync-signup-to-sheet edge function does the actual Sheets API write
-- (already deployed to the live project; this file is the record).
CREATE OR REPLACE FUNCTION public.sync_new_signup_to_sheet()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  BEGIN
    PERFORM net.http_post(
      url := 'https://pkoaxfxejgaawtwnkhvk.supabase.co/functions/v1/sync-signup-to-sheet',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object(
        'id', NEW.id,
        'name', NEW.name,
        'email', NEW.email,
        'phone', NEW.phone,
        'username', NEW.username,
        'app_platform', NEW.app_platform,
        'created_at', NEW.created_at
      )
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'sync-signup-to-sheet enqueue failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_new_signup_to_sheet() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_sync_signup_to_sheet
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_new_signup_to_sheet();
