import { appGlobal } from "../../../../logic/app"; // defeats circular import
import { OWAAccount } from "../../../../logic/Mail/OWA/OWAAccount";
import { gLicense } from "../../../../logic/util/License";
import { beforeAll, expect, test } from "vitest";

/** How often we sent the password to the server */
let logins = 0;

class TestOWAAccount extends OWAAccount {
  protected async loginCommon() {
    logins++;
  }
}

beforeAll(() => {
  appGlobal.remoteApp ??= { OWA: { getAnyScrapedAuth: async () => undefined } } as any;
  gLicense.license = { valid: true };
});

test("The login of a shared mailbox logs in the main account, but not again when it's logged in already", async () => {
  let alice = new TestOWAAccount();
  let bob = new TestOWAAccount();
  bob.initFromMainAccount(alice);

  await bob.login(false);
  expect(alice.isLoggedIn).toBe(true);
  expect(bob.isLoggedIn).toBe(true);
  expect(logins).toBe(1);

  await bob.login(false);
  expect(logins).toBe(1);
});
