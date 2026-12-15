-- Add a user_type (Creator/Brand) field to the payload sent to the
-- signup-tracking Google Sheet. The sheet now has a "User Type" column
-- (inserted and backfilled directly against the live project) between
-- App_Platform and Created_at.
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
        'user_type', case when NEW.role = 'brand' then 'Brand' else 'Creator' end,
        'created_at', NEW.created_at
      )
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'sync-signup-to-sheet enqueue failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
