import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthContext";
import { AuthPage } from "./AuthPage";

function renderPage(mode: "login" | "register") {
  return render(
    <MemoryRouter initialEntries={[`/${mode}`]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/" element={<p>Home</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("AuthPage", () => {
  it("validates with the shared schema before calling the server", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderPage("register");

    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.type(screen.getByLabelText("Password"), "123");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Name must have at least 2 characters")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("signs in, stores the token and goes home", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(200, {
          token: "jwt-token",
          expiresAt: "2026-12-31T00:00:00Z",
          user: { id: "u1", name: "Ana" },
        }),
      ),
    );
    renderPage("login");

    await userEvent.type(screen.getByLabelText("Email"), "ana@chat.test");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(localStorage.getItem("chat.token")).toBe("jwt-token");
  });

  it("shows server errors on the form", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(409, {
          error: "An account with this email already exists",
          fieldErrors: { email: "Already registered" },
        }),
      ),
    );
    renderPage("register");

    await userEvent.type(screen.getByLabelText("Name"), "Ana");
    await userEvent.type(screen.getByLabelText("Email"), "ana@chat.test");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An account with this email already exists",
    );
    expect(screen.getByText("Already registered")).toBeInTheDocument();
  });
});
