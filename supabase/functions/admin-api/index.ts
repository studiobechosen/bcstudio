import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Not signed in" }, 401);
  const caller = userData.user;

  const { data: adminRow, error: adminErr } = await admin.from("admins").select("user_id").eq("user_id", caller.id).maybeSingle();
  if (adminErr) return json({ error: "Could not check admin access: " + adminErr.message }, 500);
  if (!adminRow) return json({ error: "Admins only" }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const action = body?.action;

  try {
    if (action === "create_client") {
      const business_name = String(body.business_name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!business_name || !email || password.length < 8) return json({ error: "Business name, email and a password of 8+ characters are required" }, 400);
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) return json({ error: error.message }, 400);
      const { data: client, error: cErr } = await admin.from("clients")
        .insert({ business_name, contact_email: email, user_id: created.user.id }).select().single();
      if (cErr) {
        await admin.auth.admin.deleteUser(created.user.id);
        return json({ error: cErr.message }, 400);
      }
      await admin.rpc("cred_save", { p_user: created.user.id, p_email: email, p_password: password });
      return json({ client });
    }

    if (action === "reset_password") {
      const password = String(body.password || "");
      if (password.length < 8) return json({ error: "Password must be 8+ characters" }, 400);
      const { data: client } = await admin.from("clients").select("user_id").eq("id", body.client_id).maybeSingle();
      if (!client?.user_id) return json({ error: "Client not found" }, 404);
      const { error } = await admin.auth.admin.updateUserById(client.user_id, { password });
      if (error) return json({ error: error.message }, 400);
      const { data: u } = await admin.auth.admin.getUserById(client.user_id);
      await admin.rpc("cred_save", { p_user: client.user_id, p_email: u?.user?.email ?? "", p_password: password });
      return json({ ok: true });
    }

    if (action === "update_client") {
      const patch: Record<string, string> = {};
      if (body.business_name) patch.business_name = String(body.business_name).trim();
      const { data: client } = await admin.from("clients").select("user_id").eq("id", body.client_id).maybeSingle();
      if (!client) return json({ error: "Client not found" }, 404);
      if (body.email && client.user_id) {
        const email = String(body.email).trim().toLowerCase();
        const { error } = await admin.auth.admin.updateUserById(client.user_id, { email, email_confirm: true });
        if (error) return json({ error: error.message }, 400);
        patch.contact_email = email;
        await admin.rpc("cred_email", { p_user: client.user_id, p_email: email });
      }
      if (Object.keys(patch).length) await admin.from("clients").update(patch).eq("id", body.client_id);
      return json({ ok: true });
    }

    if (action === "delete_client") {
      const { data: client } = await admin.from("clients").select("id,user_id").eq("id", body.client_id).maybeSingle();
      if (!client) return json({ error: "Client not found" }, 404);
      const ids = (await admin.from("posts").select("id").eq("client_id", client.id)).data?.map((p: any) => p.id) ?? [];
      const { data: media } = await admin.from("post_media").select("path").in("post_id", ids);
      const paths = (media ?? []).map((m: any) => m.path).filter((p: string) => !p.startsWith("demo:"));
      for (let i = 0; i < paths.length; i += 100) await admin.storage.from("content").remove(paths.slice(i, i + 100));
      await admin.from("clients").delete().eq("id", client.id);
      if (client.user_id) { await admin.auth.admin.deleteUser(client.user_id); await admin.rpc("cred_delete", { p_user: client.user_id }); }
      return json({ ok: true });
    }

    if (action === "create_admin") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!email || password.length < 8) return json({ error: "Email and a password of 8+ characters are required" }, 400);
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) return json({ error: error.message }, 400);
      const { error: aErr } = await admin.from("admins").insert({ user_id: created.user.id, email });
      if (aErr) {
        await admin.auth.admin.deleteUser(created.user.id);
        return json({ error: aErr.message }, 400);
      }
      await admin.rpc("cred_save", { p_user: created.user.id, p_email: email, p_password: password });
      return json({ ok: true });
    }

    if (action === "reset_admin_password") {
      const password = String(body.password || "");
      if (password.length < 8) return json({ error: "Password must be 8+ characters" }, 400);
      const { data: a } = await admin.from("admins").select("user_id").eq("user_id", body.user_id).maybeSingle();
      if (!a) return json({ error: "Admin not found" }, 404);
      const { error } = await admin.auth.admin.updateUserById(body.user_id, { password });
      if (error) return json({ error: error.message }, 400);
      const { data: u } = await admin.auth.admin.getUserById(body.user_id);
      await admin.rpc("cred_save", { p_user: body.user_id, p_email: u?.user?.email ?? "", p_password: password });
      return json({ ok: true });
    }

    if (action === "delete_admin") {
      if (body.user_id === caller.id) return json({ error: "You can't remove your own admin access" }, 400);
      const { data: a } = await admin.from("admins").select("user_id").eq("user_id", body.user_id).maybeSingle();
      if (!a) return json({ error: "Admin not found" }, 404);
      await admin.from("admins").delete().eq("user_id", body.user_id);
      await admin.auth.admin.deleteUser(body.user_id);
      await admin.rpc("cred_delete", { p_user: body.user_id });
      return json({ ok: true });
    }

    if (action === "update_self") {
      const attrs: Record<string, unknown> = {};
      if (body.email) { attrs.email = String(body.email).trim().toLowerCase(); attrs.email_confirm = true; }
      if (body.password) {
        if (String(body.password).length < 8) return json({ error: "Password must be 8+ characters" }, 400);
        attrs.password = String(body.password);
      }
      if (!Object.keys(attrs).length) return json({ error: "Nothing to update" }, 400);
      const { error } = await admin.auth.admin.updateUserById(caller.id, attrs);
      if (error) return json({ error: error.message }, 400);
      if (attrs.email) await admin.from("admins").update({ email: attrs.email }).eq("user_id", caller.id);
      if (attrs.password) await admin.rpc("cred_save", { p_user: caller.id, p_email: String(attrs.email || caller.email || ""), p_password: String(attrs.password) });
      else if (attrs.email) await admin.rpc("cred_email", { p_user: caller.id, p_email: String(attrs.email) });
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
