export function createUsersRepository(adminClient) {
  async function findById(userId) {
    const { data, error } = await adminClient
      .from("users")
      .select("id, email, username, fullname, bio, profile_pic_url, is_verified, user_level, created_at")
      .eq("id", userId)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  return { findById };
}
