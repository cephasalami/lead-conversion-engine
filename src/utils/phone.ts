export function normalizePhoneNumber(phone: string): string {
  if (!phone) return '';
  // Remove all non-numeric characters (like +, -, spaces, parentheses)
  let normalized = phone.replace(/\D/g, '');
  
  // If Evolution API or Cloud API provides numbers, they are usually in international format.
  // We keep it as pure digits so database lookups are consistent.
  return normalized;
}
