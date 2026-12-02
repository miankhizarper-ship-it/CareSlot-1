export function safeUser(user) {
  return { id: user._id.toString(), name: user.name, email: user.email, role: user.role, isActive: user.isActive !== false, phone: user.phone ?? '', city: user.city ?? '', createdAt: user.createdAt };
}
