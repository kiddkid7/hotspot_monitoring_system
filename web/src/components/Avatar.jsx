export function Avatar({ user, className = "h-9 w-9", admin = false }) {
  const name = user?.display_name || user?.username || (admin ? "管" : "用");
  if (user?.avatar) {
    return <img src={user.avatar} alt={name} className={`${className} rounded-full object-cover`} />;
  }
  return <img src="/assets/user-avatar.png" alt={name} className={`${className} rounded-full bg-white object-cover`} />;
}
