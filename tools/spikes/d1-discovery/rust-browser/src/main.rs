// Browses _lanst._tcp for N seconds and prints one line per resolved instance.
use mdns_sd::{ServiceDaemon, ServiceEvent};
use std::time::{Duration, Instant};

fn main() {
    let secs: u64 = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(8);
    let daemon = ServiceDaemon::new().expect("daemon");
    let rx = daemon.browse("_lanst._tcp.local.").expect("browse");
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if let Ok(ev) = rx.recv_timeout(Duration::from_millis(200)) {
            match ev {
                ServiceEvent::ServiceResolved(i) => {
                    let addrs: Vec<String> = i.get_addresses().iter().map(|a| a.to_string()).collect();
                    println!(
                        "RESOLVED name={} port={} v={:?} id={:?} addrs={}",
                        i.get_fullname(),
                        i.get_port(),
                        i.get_property_val_str("v"),
                        i.get_property_val_str("id"),
                        addrs.join(",")
                    );
                }
                ServiceEvent::ServiceRemoved(_, full) => println!("REMOVED {full}"),
                _ => {}
            }
        }
    }
    let _ = daemon.shutdown();
}
