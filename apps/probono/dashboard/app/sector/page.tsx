import type { Metadata } from 'next';
import { pageMetadata } from '../../lib/site-meta';
import { sydneyShortDate } from '../../lib/au-date';
import { databaseConfigured, getPool } from '../../lib/db';
import locations from '../../lib/sector-locations.json';
import SectorDirectory from '../sector-directory';
import SectorExplorer from '../sector-explorer';
import {
  COMPILED,
  ORGANISATIONS,
  RESEARCH_NOTES,
  markMonitored,
} from '../../lib/sector-data';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({
  title: 'The sector',
  description:
    'A researched directory of the organisations that fund, coordinate, deliver or study legal assistance in Australia, and how funding and referrals connect them.',
  path: '/sector',
});

export default async function SectorPage() {
  const monitoringAvailable = databaseConfigured();
  const { rows } = monitoringAvailable
    ? await getPool().query<{ name: string; url: string }>(`SELECT name, url FROM sources WHERE active`)
    : { rows: [] };
  const orgs = markMonitored(
    ORGANISATIONS,
    rows.map((r) => ({ name: r.name as string, url: r.url as string })),
  );

  const monitored = orgs.filter((o) => o.monitored).length;

  return (
    <>
      <header className="page-bar">
        <div className="page-bar-title">
          <h1>The legal assistance sector</h1>
          <dl className="bar-stats" aria-label="Sector snapshot">
            <div className="stat">
              <dt>organisations</dt>
              <dd>{orgs.length}</dd>
            </div>
            <div className="stat">
              <dt>offices mapped</dt>
              <dd>{locations.locations.length}</dd>
            </div>
            <div className="stat">
              <dt>jurisdictions</dt>
              <dd>9</dd>
            </div>
            <div className="stat">
              <dt>radar sources</dt>
              <dd>{monitoringAvailable ? monitored : '—'}</dd>
            </div>
            <div className="stat">
              <dt title="National Access to Justice Partnership 2025–30">
                <abbr title="National Access to Justice Partnership">NAJP</abbr> 2025–30
              </dt>
              <dd>$3.9b</dd>
            </div>
          </dl>
        </div>
        <nav className="filters page-bar-actions phone-jump" aria-label="On this page">
          <a href="#sector-map">Map</a>
          <a href="#sector-directory">Directory</a>
          <a href="#sector-funding">Funding</a>
          <a href="#sector-method">Method</a>
        </nav>
      </header>
      <p className="page-intro">
        Who funds, coordinates, delivers and studies legal help in Australia, and how money and
        referrals move between them. Compiled {sydneyShortDate(COMPILED)}.
      </p>

      <section id="sector-map" aria-label="Map and system" className="page-section">
        <SectorExplorer orgs={orgs} monitoringAvailable={monitoringAvailable} />
      </section>

      <section id="sector-directory" aria-labelledby="sector-directory-title" className="page-section">
        <h2 id="sector-directory-title" className="section-heading">
          Directory
        </h2>
        <p className="section-intro">
          Every researched organisation and program, by primary kind. Core provider networks are
          directory-based; the other kinds are selective rather than a full census. Open a row for
          its funding line and website.{' '}
          {monitoringAvailable
            ? 'A green dot marks an active radar source.'
            : 'Live radar-source coverage is unavailable in this local preview.'}
        </p>
        <SectorDirectory orgs={orgs} monitoringAvailable={monitoringAvailable} />
      </section>

      <section id="sector-funding" aria-label="The National Access to Justice Partnership" className="page-section">
        <h2 className="section-heading">The funding agreement</h2>
        <div
          className="table-wrap"
          role="region"
          aria-label="National Access to Justice Partnership facts"
          tabIndex={0}
        >
          <table>
            <tbody>
              <tr>
                <th scope="row">Current agreement</th>
                <td>National Access to Justice Partnership (NAJP) 2025–30</td>
              </tr>
              <tr>
                <th scope="row">Term</th>
                <td>1 July 2025 to 30 June 2030</td>
              </tr>
              <tr>
                <th scope="row">Value</th>
                <td>Estimated $3.863790 billion GST exclusive; publicly rounded to $3.9 billion</td>
              </tr>
              <tr>
                <th scope="row">CLC and women&rsquo;s legal services share</th>
                <td>$833 million, a 74% increase on the previous agreement</td>
              </tr>
              <tr>
                <th scope="row">Replaced</th>
                <td>National Legal Assistance Partnership (NLAP) 2020–25, expired 30 June 2025</td>
              </tr>
              <tr>
                <th scope="row">Separate Commonwealth program</th>
                <td>
                  Community Legal Services Program 2025–30: $67.5 million for national peaks,
                  national services and self-representation services outside the NAJP
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="section-note">
          Recent renames: the National Association of Community Legal Centres became Community
          Legal Centres Australia in 2020; the National FVPLS Forum became First Nations Advocates
          Against Family Violence.
        </p>
      </section>

      <section id="sector-method" aria-label="Method" className="page-section sector-method">
        <h2 className="section-heading">Method</h2>
        <p className="section-intro">
          Compiled {sydneyShortDate(COMPILED)} from published member and service directories: National Legal Aid,
          CLCs Australia and its state and territory associations, WLSA, NATSILS, FNAAFV, the Law
          Council&rsquo;s constituent-body register and the Australian Pro Bono Centre&rsquo;s scheme
          directory. Names, roles and URLs come from each organisation&rsquo;s own site or its
          peak&rsquo;s directory where available.
        </p>
        <p className="section-intro">
          Funding attributions are indicative and not audited. An organisation counts as a radar
          source when an active source shares its website; a few sources publish from a different
          domain than the one recorded here and are not matched.
        </p>
        <p className="section-intro">
          Primary-office locations on the map were compiled {sydneyShortDate(locations.checked)} from each
          organisation&rsquo;s own website or its peak body&rsquo;s directory (the source page is
          linked on each record) and geocoded with OpenStreetMap Nominatim. The map is not a
          representation of every branch, outreach site, national or online service, cross-border
          service footprint or overlapping funded program.{' '}
          {locations.unresolved.length} organisations publish no verifiable address and are not
          mapped.
        </p>
        {RESEARCH_NOTES.map((n, i) => {
          const title = n.split(':')[0];
          return (
            <details className="sector-note" key={i}>
              <summary>{title.length > 72 ? `${title.slice(0, 71)}…` : title}</summary>
              <p>{n}</p>
            </details>
          );
        })}
      </section>
    </>
  );
}
