export function Avatar({ user, className = "h-9 w-9", admin = false }) {
  const name = user?.display_name || user?.username || (admin ? "管" : "用");
  if (user?.avatar) {
    return <img src={user.avatar} alt={name} className={`${className} rounded-full object-cover`} />;
  }
  return (
    <span className={`${className} inline-flex items-center justify-center rounded-full text-sm text-white ${admin ? "bg-slate-800" : "bg-blue-700"}`}>
      {name.slice(0, 1)}
    </span>
  );
}
