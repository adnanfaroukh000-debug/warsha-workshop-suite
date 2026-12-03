export const notificationKey = (
  company: string,
  user?: string,
  role?: string,
) =>
  user && role
    ? (["price-notifications", company, user, role] as const)
    : (["price-notifications", company] as const);
