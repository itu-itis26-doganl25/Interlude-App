import { Link } from 'react-router-dom';
import { paths } from '../app/paths';
import { Icon } from '../components/Icon';
import { DiscoverySections } from '../features/discovery/DiscoverySections';

export function HomePage() {
  return (
    <div className="page-container">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-content">
          <span className="hero-kicker"><span className="kicker-dot" /> Rooms are live</span>
          <h1 id="home-title">Find your rhythm.<br /><em>Share the moment.</em></h1>
          <p>Stream the catalogue, open a room, and hear the same second of the same track as your friends.</p>
          <div className="hero-actions">
            <Link className="button button-primary" to={paths.catalogue}>Explore music <Icon name="arrow" /></Link>
            <Link className="button button-ghost" to={paths.rooms}>Listening rooms</Link>
          </div>
        </div>
        <div className="hero-record" aria-hidden="true"><div className="record-center" /></div>
      </section>
      <DiscoverySections />
    </div>
  );
}
