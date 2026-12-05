-- Security-definer RPCs use only schema-qualified objects. Remove writable schemas from their search path.
alter function public.book_india_community_seats(uuid, integer, text, text, text) set search_path = '';
alter function public.cancel_india_community_booking(uuid) set search_path = '';
