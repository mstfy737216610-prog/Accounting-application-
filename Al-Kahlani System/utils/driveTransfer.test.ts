import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBranchConnectionCard,
  inspectIncomingDatabasePayload,
  parseGoogleDriveUrl,
} from './driveTransfer.ts';
import { encodeAlkdbBackup } from './databaseEngine.ts';
import { buildOrganizationSetupPackage } from './syncEngine.ts';
import { createCleanInitialState } from '../data/seedData.ts';

describe('driveTransfer utilities', () => {
  it('parses standard Google Drive file links, open?id links, uc links, folder links, and raw IDs', () => {
    const sampleId = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';

    const viewLink = parseGoogleDriveUrl(`https://drive.google.com/file/d/${sampleId}/view?usp=sharing`);
    assert.equal(viewLink.ok, true);
    assert.equal(viewLink.kind, 'gdrive_file');
    assert.equal(viewLink.fileId, sampleId);
    assert.ok(viewLink.downloadUrls.length >= 2);
    assert.ok(viewLink.downloadUrls[0].includes(sampleId));

    const openLink = parseGoogleDriveUrl(`https://drive.google.com/open?id=${sampleId}`);
    assert.equal(openLink.ok, true);
    assert.equal(openLink.fileId, sampleId);

    const rawId = parseGoogleDriveUrl(sampleId);
    assert.equal(rawId.ok, true);
    assert.equal(rawId.kind, 'gdrive_file');
    assert.equal(rawId.fileId, sampleId);

    const folderLink = parseGoogleDriveUrl(`https://drive.google.com/drive/folders/${sampleId}?usp=sharing`);
    assert.equal(folderLink.ok, true);
    assert.equal(folderLink.kind, 'gdrive_folder');
    assert.equal(folderLink.downloadUrls.length, 0);

    const dropbox = parseGoogleDriveUrl('https://www.dropbox.com/s/xyz/backup.alkdb?dl=0');
    assert.equal(dropbox.ok, true);
    assert.equal(dropbox.kind, 'direct_url');
    assert.ok(dropbox.downloadUrls[0].includes('dl=1'));

    const empty = parseGoogleDriveUrl('   ');
    assert.equal(empty.ok, false);
    assert.equal(empty.kind, 'invalid');
  });

  it('inspects ALKDB2 backup, legacy JSON backup, org setup package, and rejects HTML pages', async () => {
    const state = createCleanInitialState();

    // HTML error page detection
    const htmlRes = await inspectIncomingDatabasePayload('<!DOCTYPE html><html><body>Sign in</body></html>');
    assert.equal(htmlRes.ok, false);

    // ALKDB2 container
    const encoded = await encodeAlkdbBackup(state);
    const alkRes = await inspectIncomingDatabasePayload(encoded.content);
    assert.equal(alkRes.ok, true);
    if (alkRes.ok) {
      assert.equal(alkRes.kind, 'full_backup');
      assert.equal(alkRes.branches.length, state.branches.length);
      assert.equal(alkRes.users.length, state.users.length);
    }

    // Legacy JSON
    const jsonRes = await inspectIncomingDatabasePayload(JSON.stringify(state));
    assert.equal(jsonRes.ok, true);
    if (jsonRes.ok) {
      assert.equal(jsonRes.kind, 'full_backup');
    }

    // Org setup package
    const orgPkg = buildOrganizationSetupPackage({
      state,
      exportedBy: 'مدير النظام',
      orgSyncEmail: 'sync@alkahlani.ye',
      targetBranchId: 'all',
    });
    const orgRes = await inspectIncomingDatabasePayload(JSON.stringify(orgPkg));
    assert.equal(orgRes.ok, true);
    if (orgRes.ok) {
      assert.equal(orgRes.kind, 'org_setup');
      assert.equal(orgRes.orgSyncEmail, 'sync@alkahlani.ye');
    }
  });

  it('builds Arabic WhatsApp branch connection card with instructions and link', () => {
    const card = buildBranchConnectionCard({
      companyName: 'مكتب الكحلاني',
      databaseName: 'alkahlani_main',
      branchName: 'فرع إب',
      branchCode: 'IBB-02',
      orgSyncEmail: 'sync@alkahlani.ye',
      driveFileUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
      usernameHint: 'ahmed_ibb',
    });
    assert.ok(card.includes('مكتب الكحلاني'));
    assert.ok(card.includes('فرع إب'));
    assert.ok(card.includes('alkahlani_main'));
    assert.ok(card.includes('ahmed_ibb'));
    assert.ok(card.includes('Google Drive'));
  });
});
