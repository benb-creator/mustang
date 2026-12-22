import { appGlobal } from "../../../../logic/app"; // defeats circular import
import { EWSAccount } from "../../../../logic/Mail/EWS/EWSAccount";
import { EWSFolder } from "../../../../logic/Mail/EWS/EWSFolder";
import { EWSCalendar } from "../../../../logic/Calendar/EWS/EWSCalendar";
import { EWSAddressbook } from "../../../../logic/Contacts/EWS/EWSAddressbook";
import { type Account, LoginError } from "../../../../logic/Abstract/Account";
import { SpecialFolder } from "../../../../logic/Mail/Folder";
import { gLicense } from "../../../../logic/util/License";
import { sleep } from "../../../../logic/util/util";
import { waitFor } from "../../util/waitFor";
import { beforeEach, expect, test } from "vitest";

/** The folders that we subscribed to on the server, in order. "all" = all folders of Alice. */
let subscribed: string[];
/** How often we opened a notification stream */
let streams: number;
/** The accounts that got their initial sync, in order */
let synced: Account[];
/** The server answers our subscription requests with this error */
let subscribeError: Error | null;
let backgroundErrors: Error[];

class TestEWSAccount extends EWSAccount {
  async callEWS(request: any): Promise<any> {
    let folders = request.m$Subscribe?.m$StreamingSubscriptionRequest.t$FolderIds;
    let folderID = folders ? folders.t$FolderId.Id : "all";
    subscribed.push(folderID);
    if (subscribeError) {
      throw subscribeError;
    }
    return { SubscriptionId: "subscription-" + folderID };
  }

  async callStream() {
    streams++;
  }

  /** Like the server, this is the only source for the ID of the inbox */
  async listFolders() {
    let inbox = new EWSFolder(this);
    inbox.id = this.name + "-inbox";
    inbox.specialFolder = SpecialFolder.Inbox;
    inbox.getNewMessages = async () => {
      synced.push(this);
      return null;
    };
    this.rootFolders.add(inbox);
  }

  newTags(): any {
    return { load: async () => undefined };
  }
}

class TestCalendar extends EWSCalendar {
  async listEvents() {
    synced.push(this);
  }
}

class TestAddressbook extends EWSAddressbook {
  async listContacts() {
    synced.push(this);
  }
}

// Alice's own account, and what Bob shared with her
let alice: TestEWSAccount;
let aliceCalendar: TestCalendar;
let bob: TestEWSAccount;
let bobCalendar: TestCalendar;
let bobAddressbook: TestAddressbook;

beforeEach(() => {
  subscribed = [];
  streams = 0;
  synced = [];
  subscribeError = null;
  backgroundErrors = [];
  alice = new TestEWSAccount();
  alice.name = "alice";
  alice.username = "alice@example.com";
  aliceCalendar = newDependent(new TestCalendar(), "alice");
  aliceCalendar.folderID = "alice-calendar";
  bob = newDependent(new TestEWSAccount(), "bob");
  bobCalendar = newDependent(new TestCalendar(), "bob");
  bobCalendar.folderID = "bob-calendar";
  bobAddressbook = newDependent(new TestAddressbook(), "bob");
  bobAddressbook.folderID = "bob-addressbook";
  appGlobal.emailAccounts.replaceAll([alice, bob]);
  appGlobal.calendars.replaceAll([aliceCalendar, bobCalendar]);
  appGlobal.addressbooks.replaceAll([bobAddressbook]);
  for (let account of [alice, aliceCalendar, bob, bobCalendar, bobAddressbook]) {
    account.errorCallback = ex => backgroundErrors.push(ex);
  }
  gLicense.license = { valid: true }; // after adding the accounts, which resets it
});

function newDependent<T extends Account>(account: T, user: string): T {
  account.initFromMainAccount(alice);
  account.name = user;
  account.username = user + "@example.com";
  return account;
}

async function waitForStreams(count: number) {
  await waitFor(() => streams >= count);
  await sleep(0.01); // Would there be more?
  expect(streams).toBe(count);
}

test("The login alone gets the notifications of our account and of the calendars and address books shared with us", async () => {
  await alice.login(false);
  await waitForStreams(3);

  expect(subscribed).toHaveLength(3);
  expect(subscribed).toEqual(expect.arrayContaining(["all", "bob-calendar", "bob-addressbook"]));
  expect(synced).toEqual([]);
});

test("The login and then the startup subscribe once per account", async () => {
  await alice.loginAndStartup(false);
  await waitForStreams(4);

  expect(subscribed).toHaveLength(4);
  expect(subscribed).toEqual(expect.arrayContaining(["all", "bob-calendar", "bob-addressbook", "bob-inbox"]));
  expect(synced).toHaveLength(5);
});

test("The login of a shared address book logs in the main account, and subscribes once per account", async () => {
  await bobAddressbook.login(true);
  await waitForStreams(3);

  expect(alice.isLoggedIn).toBe(true);
  expect(subscribed).toHaveLength(3);
  expect(subscribed).toEqual(expect.arrayContaining(["all", "bob-calendar", "bob-addressbook"]));
});

test("The login of a shared calendar does not log in the main account again", async () => {
  await alice.loginAndStartup(false);
  await waitForStreams(4);
  synced = [];

  await bobCalendar.loginAndStartup(true);

  expect(streams).toBe(5);
  expect(subscribed).toHaveLength(4);
  expect(synced).toEqual([bobCalendar]);
});

test("When we add a shared mailbox, we don't know its folders yet. It's synced and gets its notifications.", async () => {
  await alice.login(false);
  await waitForStreams(3);
  let carol = newDependent(new TestEWSAccount(), "carol");
  appGlobal.emailAccounts.add(carol);

  await carol.loginAndStartup(false);

  expect(synced).toEqual([carol]);
  expect(subscribed).toContain("carol-inbox");
});

test("The server refuses the notifications, but everything else works", async () => {
  subscribeError = new Error("Access is denied");

  await alice.loginAndStartup(false);
  await waitFor(() => backgroundErrors.length == 4);

  expect(alice.isLoggedIn).toBe(true);
  expect(synced).toHaveLength(5);
});

test("With a wrong password, the login fails, and we don't try the password again for the dependent accounts", async () => {
  subscribeError = new LoginError(null, "Password incorrect");

  await expect(alice.loginAndStartup(false)).rejects.toThrow("Password incorrect");

  expect(alice.isLoggedIn).toBe(false);
  expect(subscribed).toHaveLength(1);
});

test("While the server can't be reached, we are not logged in, so that the app tries again", async () => {
  subscribeError = new TypeError("Failed to fetch");

  await expect(alice.loginAndStartup(false)).rejects.toThrow("Failed to fetch");
  expect(alice.isLoggedIn).toBe(false);

  subscribeError = null;
  await alice.loginAndStartup(false);
  expect(alice.isLoggedIn).toBe(true);
});
