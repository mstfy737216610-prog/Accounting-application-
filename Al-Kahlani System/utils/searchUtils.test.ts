import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesSmartQuery,
  normalizeArabic,
  sanitizeDatabaseName,
  searchOfflinePlaces,
} from './searchUtils';

describe('searchUtils — Arabic Normalization, DB Naming & Yemen Places', () => {
  it('normalizes hamza, ta-marbuta, alif-maqsura, diacritics, and Arabic-Indic digits', () => {
    assert.equal(normalizeArabic('أَحْمَدُ مَدرَسَةُ الهُدَى'), 'احمد مدرسه الهدي');
    assert.equal(normalizeArabic('٧٧٧١٢٣٤٥٦'), '777123456');
    assert.equal(normalizeArabic('إبّ — آلات'), 'اب — الات');
  });

  it('matches multi-token queries across Arabic variations and numerals', () => {
    assert.equal(matchesSmartQuery(['أحمد صالح الهمداني', '٧٧٧٤٤٤٥٥٥'], 'احمد 777'), true);
    assert.equal(matchesSmartQuery(['بقالة السلامة', 'حي حدة'], 'بقاله حده'), true);
    assert.equal(matchesSmartQuery(['مبيد سوبر أكس'], 'سماد يوريا'), false);
  });

  it('sanitizes custom database names safely for Android and Google Drive', () => {
    assert.equal(sanitizeDatabaseName('مكتب الكحلاني / فرع إب*'), 'مكتب_الكحلاني_فرع_إب');
    assert.equal(sanitizeDatabaseName('   '), 'alkahlani_erp');
    assert.equal(sanitizeDatabaseName('Al-Rayyan_Main:2026'), 'Al-Rayyan_Main2026');
  });

  it('finds Yemen cities and neighborhoods offline with normalized Arabic queries', () => {
    const hadda = searchOfflinePlaces('حده');
    assert.ok(hadda.some((p) => p.id === 'ye-sanaa-hadda'));
    const ibb = searchOfflinePlaces('اب');
    assert.ok(ibb.some((p) => p.id === 'ye-ibb'));
    const shumaila = searchOfflinePlaces('شميله');
    assert.ok(shumaila.some((p) => p.id === 'ye-sanaa-shumaila'));
  });
});
