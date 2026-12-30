/** better-auth's endpoints. The middleware serves them on the portal host only. */
export {
  handleAuthRequest as GET,
  handleAuthRequest as POST,
} from '@/lib/portal/auth';
