# E4 report: excluding noisy runs (load1 before or after above 4)

Runs included: run01-c1-unthrottled, run02-c1-onethread, run03-c2-unthrottled, run04-c2-onethread, run05-c3-unthrottled, run06-c3-onethread, run07-c4-unthrottled, run08-c4-onethread, run09-c5-unthrottled, run10-c5-onethread

## Profile unthrottled (5 runs)

### Part 1: split of 1000 requests (concurrency 8, new connection per request)

| variant | phase | run | split | errors | PSS kB per process | PSS total kB | within +-20% and 0 errors |
|---|---|---|---|---|---|---|---|
| ctl | ctl-single | run01 | ctl1:1000 | 0 | http:ctl1=38754 | 38754 | n/a |
| ctl | ctl-single | run03 | ctl1:1000 | 0 | http:ctl1=38784 | 38784 | n/a |
| ctl | ctl-single | run05 | ctl1:1000 | 0 | http:ctl1=39090 | 39090 | n/a |
| ctl | ctl-single | run07 | ctl1:1000 | 0 | http:ctl1=38766 | 38766 | n/a |
| ctl | ctl-single | run09 | ctl1:1000 | 0 | http:ctl1=38786 | 38786 | n/a |
| a | a-balanced | run01 | a1:1000 a2:0 | 0 | http:a1=38692 | 38692 | NO |
| a | a-balanced | run03 | a1:1000 a2:0 | 0 | http:a1=38524 | 38524 | NO |
| a | a-balanced | run05 | a1:1000 a2:0 | 0 | http:a1=38832 | 38832 | NO |
| a | a-balanced | run07 | a1:1000 a2:0 | 0 | http:a1=38542 | 38542 | NO |
| a | a-balanced | run09 | a1:1000 a2:0 | 0 | http:a1=38720 | 38720 | NO |
| a | a-negctl | run01 | a1:1000 a2:0 | 0 | http:a1=38181 | 38181 | NO |
| a | a-negctl | run03 | a1:1000 a2:0 | 0 | http:a1=36994 | 36994 | NO |
| a | a-negctl | run05 | a1:1000 a2:0 | 0 | http:a1=36508 | 36508 | NO |
| a | a-negctl | run07 | a1:1000 a2:0 | 0 | http:a1=37498 | 37498 | NO |
| a | a-negctl | run09 | a1:1000 a2:0 | 0 | http:a1=37602 | 37602 | NO |
| b0 | b0-balanced | run01 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run03 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run05 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run07 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run09 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run01 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run03 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run05 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run07 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run09 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b | b-balanced | run01 | w1:509 w2:491 | 0 | cluster=7711, cluster=24828, cluster=24452 | 56991 | yes |
| b | b-balanced | run03 | w1:486 w2:514 | 0 | cluster=7677, cluster=24454, cluster=24608 | 56739 | yes |
| b | b-balanced | run05 | w1:495 w2:505 | 0 | cluster=7700, cluster=24643, cluster=26039 | 58382 | yes |
| b | b-balanced | run07 | w1:490 w2:510 | 0 | cluster=7676, cluster=24499, cluster=24458 | 56633 | yes |
| b | b-balanced | run09 | w1:520 w2:480 | 0 | cluster=7691, cluster=26154, cluster=24448 | 58293 | yes |
| b | b-negctl | run01 | w1:1000 w2:0 | 0 | cluster=7857, cluster=35797 | 43654 | NO |
| b | b-negctl | run03 | w1:1000 w2:0 | 0 | cluster=7823, cluster=35837 | 43660 | NO |
| b | b-negctl | run05 | w1:1000 w2:0 | 0 | cluster=7846, cluster=35586 | 43432 | NO |
| b | b-negctl | run07 | w1:1000 w2:0 | 0 | cluster=7814, cluster=35482 | 43296 | NO |
| b | b-negctl | run09 | w1:1000 w2:0 | 0 | cluster=7837, cluster=35493 | 43330 | NO |
| c | c-balanced | run01 | c-b1:500 c-b2:500 | 0 | http:c-b1=23606, http:c-b2=23576, proxy:proxy=31953 | 79135 | yes |
| c | c-balanced | run03 | c-b1:500 c-b2:500 | 0 | http:c-b1=23653, http:c-b2=23573, proxy:proxy=32516 | 79742 | yes |
| c | c-balanced | run05 | c-b1:500 c-b2:500 | 0 | http:c-b1=23391, http:c-b2=23487, proxy:proxy=34212 | 81090 | yes |
| c | c-balanced | run07 | c-b1:500 c-b2:500 | 0 | http:c-b1=23479, http:c-b2=23697, proxy:proxy=33620 | 80796 | yes |
| c | c-balanced | run09 | c-b1:500 c-b2:500 | 0 | http:c-b1=23406, http:c-b2=23532, proxy:proxy=33404 | 80342 | yes |
| c | c-negctl | run01 | c-b1:500 c-b2:0 | 301x bad reply: ""; 199x ECONNRESET: read ECONNRESET | http:c-b1=27413, proxy:proxy=35437 | 62850 | NO |
| c | c-negctl | run03 | c-b1:500 c-b2:0 | 269x bad reply: ""; 231x ECONNRESET: read ECONNRESET | http:c-b1=27860, proxy:proxy=37293 | 65153 | NO |
| c | c-negctl | run05 | c-b1:500 c-b2:0 | 250x bad reply: ""; 250x ECONNRESET: read ECONNRESET | http:c-b1=27809, proxy:proxy=37739 | 65548 | NO |
| c | c-negctl | run07 | c-b1:500 c-b2:0 | 284x bad reply: ""; 216x ECONNRESET: read ECONNRESET | http:c-b1=27257, proxy:proxy=38007 | 65264 | NO |
| c | c-negctl | run09 | c-b1:500 c-b2:0 | 258x bad reply: ""; 242x ECONNRESET: read ECONNRESET | http:c-b1=28071, proxy:proxy=36499 | 64570 | NO |
| d | d-balanced | run01 | d1:512 d2:488 | 0 | bun:d1=13484, bun:d2=13522 | 27006 | yes |
| d | d-balanced | run03 | d1:486 d2:514 | 0 | bun:d1=13487, bun:d2=13523 | 27010 | yes |
| d | d-balanced | run05 | d1:488 d2:512 | 0 | bun:d1=13483, bun:d2=13507 | 26990 | yes |
| d | d-balanced | run07 | d1:513 d2:487 | 0 | bun:d1=13493, bun:d2=13471 | 26964 | yes |
| d | d-balanced | run09 | d1:500 d2:500 | 0 | bun:d1=13492, bun:d2=13479 | 26971 | yes |
| d | d-negctl | run01 | d1:1000 d2:0 | 0 | bun:d1=13420 | 13420 | NO |
| d | d-negctl | run03 | d1:1000 d2:0 | 0 | bun:d1=13638 | 13638 | NO |
| d | d-negctl | run05 | d1:1000 d2:0 | 0 | bun:d1=13430 | 13430 | NO |
| d | d-negctl | run07 | d1:1000 d2:0 | 0 | bun:d1=13644 | 13644 | NO |
| d | d-negctl | run09 | d1:1000 d2:0 | 0 | bun:d1=13426 | 13426 | NO |

Summary (balanced phases): min / median / max of the busiest instance count, errors, PSS total kB

| variant | runs | busiest instance (of 1000) | errors | PSS total kB | runs passing S3 E4 |
|---|---|---|---|---|---|
| control (1 instance) | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 38754 / 38784 / 39090 | n/a (control) |
| (a) node:http reusePort x2 | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 38524 / 38692 / 38832 | 0/5 |
| (b0) node:cluster via runtime role | 5 | 0 / 0 / 0 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 0/5 |
| (b) node:cluster, BUN_BE_BUN=1 | 5 | 505 / 510 / 520 | 0 / 0 / 0 | 56633 / 56991 / 58382 | 5/5 |
| (c) TCP proxy + 2 backends | 5 | 500 / 500 / 500 | 0 / 0 / 0 | 79135 / 80342 / 81090 | 5/5 |
| (d) Bun.serve reusePort x2 | 5 | 500 / 512 / 514 | 0 / 0 / 0 | 26964 / 26990 / 27010 | 5/5 |

### Part 2: two processes, 1000 inserts each, BEGIN IMMEDIATE, busy_timeout 5000

| variant | run | SQLITE_BUSY / errors w1 | errors w2 | rows ok w1 / w2 | final count | distinct (proc,seq) | integrity | total wall ms | writer wall ms w1 / w2 |
|---|---|---|---|---|---|---|---|---|---|
| sql-del (delete) | run01 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1833 | 898 / 1833 |
| sql-del (delete) | run03 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2380 | 2379 / 1198 |
| sql-del (delete) | run05 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2775 | 1523 / 2775 |
| sql-del (delete) | run07 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2385 | 2385 / 1167 |
| sql-del (delete) | run09 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1796 | 877 / 1796 |
| sql-wal (wal) | run01 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 993 | 991 / 840 |
| sql-wal (wal) | run03 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 651 | 489 / 650 |
| sql-wal (wal) | run05 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 685 | 516 / 685 |
| sql-wal (wal) | run07 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 701 | 701 / 456 |
| sql-wal (wal) | run09 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 650 | 650 / 494 |

Summary: total wall ms min / median / max, ratio to journal_mode delete (median)

- sql-del: 1796 / 2380 / 2775 (n=5), ratio 1.00
- sql-wal: 650 / 685 / 993 (n=5), ratio 0.29

## Profile onethread (5 runs)

### Part 1: split of 1000 requests (concurrency 8, new connection per request)

| variant | phase | run | split | errors | PSS kB per process | PSS total kB | within +-20% and 0 errors |
|---|---|---|---|---|---|---|---|
| ctl | ctl-single | run02 | ctl1:1000 | 0 | http:ctl1=31790 | 31790 | n/a |
| ctl | ctl-single | run04 | ctl1:1000 | 0 | http:ctl1=31200 | 31200 | n/a |
| ctl | ctl-single | run06 | ctl1:1000 | 0 | http:ctl1=29366 | 29366 | n/a |
| ctl | ctl-single | run08 | ctl1:1000 | 0 | http:ctl1=31708 | 31708 | n/a |
| ctl | ctl-single | run10 | ctl1:1000 | 0 | http:ctl1=31134 | 31134 | n/a |
| a | a-balanced | run02 | a1:1000 a2:0 | 0 | http:a1=31542 | 31542 | NO |
| a | a-balanced | run04 | a1:1000 a2:0 | 0 | http:a1=32940 | 32940 | NO |
| a | a-balanced | run06 | a1:1000 a2:0 | 0 | http:a1=32216 | 32216 | NO |
| a | a-balanced | run08 | a1:1000 a2:0 | 0 | http:a1=31036 | 31036 | NO |
| a | a-balanced | run10 | a1:1000 a2:0 | 0 | http:a1=30235 | 30235 | NO |
| a | a-negctl | run02 | a1:1000 a2:0 | 0 | http:a1=32140 | 32140 | NO |
| a | a-negctl | run04 | a1:1000 a2:0 | 0 | http:a1=33114 | 33114 | NO |
| a | a-negctl | run06 | a1:1000 a2:0 | 0 | http:a1=33704 | 33704 | NO |
| a | a-negctl | run08 | a1:1000 a2:0 | 0 | http:a1=31916 | 31916 | NO |
| a | a-negctl | run10 | a1:1000 a2:0 | 0 | http:a1=32029 | 32029 | NO |
| b0 | b0-balanced | run02 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run04 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run06 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run08 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run10 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run02 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run04 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run06 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run08 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run10 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b | b-balanced | run02 | w1:512 w2:488 | 0 | cluster=8292, cluster=21086, cluster=20917 | 50295 | yes |
| b | b-balanced | run04 | w1:500 w2:500 | 0 | cluster=8378, cluster=21304, cluster=21071 | 50753 | yes |
| b | b-balanced | run06 | w1:509 w2:491 | 0 | cluster=8442, cluster=20949, cluster=20933 | 50324 | yes |
| b | b-balanced | run08 | w1:494 w2:506 | 0 | cluster=8429, cluster=20945, cluster=20959 | 50333 | yes |
| b | b-balanced | run10 | w1:507 w2:493 | 0 | cluster=8507, cluster=21295, cluster=21279 | 51081 | yes |
| b | b-negctl | run02 | w1:1000 w2:0 | 0 | cluster=8820, cluster=28420 | 37240 | NO |
| b | b-negctl | run04 | w1:1000 w2:0 | 0 | cluster=8675, cluster=29625 | 38300 | NO |
| b | b-negctl | run06 | w1:1000 w2:0 | 0 | cluster=8642, cluster=28771 | 37413 | NO |
| b | b-negctl | run08 | w1:1000 w2:0 | 0 | cluster=8774, cluster=28922 | 37696 | NO |
| b | b-negctl | run10 | w1:1000 w2:0 | 0 | cluster=8675, cluster=27777 | 36452 | NO |
| c | c-balanced | run02 | c-b1:500 c-b2:500 | 0 | http:c-b1=20108, http:c-b2=19894, proxy:proxy=25350 | 65352 | yes |
| c | c-balanced | run04 | c-b1:500 c-b2:500 | 0 | http:c-b1=19645, http:c-b2=20174, proxy:proxy=23868 | 63687 | yes |
| c | c-balanced | run06 | c-b1:500 c-b2:500 | 0 | http:c-b1=20049, http:c-b2=19657, proxy:proxy=24938 | 64644 | yes |
| c | c-balanced | run08 | c-b1:500 c-b2:500 | 0 | http:c-b1=19903, http:c-b2=19942, proxy:proxy=23560 | 63405 | yes |
| c | c-balanced | run10 | c-b1:500 c-b2:500 | 0 | http:c-b1=19523, http:c-b2=19819, proxy:proxy=23836 | 63178 | yes |
| c | c-negctl | run02 | c-b1:500 c-b2:0 | 140x ECONNRESET: read ECONNRESET; 360x bad reply: "" | http:c-b1=21369, proxy:proxy=29558 | 50927 | NO |
| c | c-negctl | run04 | c-b1:500 c-b2:0 | 132x ECONNRESET: read ECONNRESET; 368x bad reply: "" | http:c-b1=22037, proxy:proxy=28845 | 50882 | NO |
| c | c-negctl | run06 | c-b1:500 c-b2:0 | 166x ECONNRESET: read ECONNRESET; 334x bad reply: "" | http:c-b1=22842, proxy:proxy=27568 | 50410 | NO |
| c | c-negctl | run08 | c-b1:500 c-b2:0 | 157x ECONNRESET: read ECONNRESET; 343x bad reply: "" | http:c-b1=22067, proxy:proxy=27800 | 49867 | NO |
| c | c-negctl | run10 | c-b1:500 c-b2:0 | 156x ECONNRESET: read ECONNRESET; 344x bad reply: "" | http:c-b1=20341, proxy:proxy=24882 | 45223 | NO |
| d | d-balanced | run02 | d1:502 d2:498 | 0 | bun:d1=13379, bun:d2=13367 | 26746 | yes |
| d | d-balanced | run04 | d1:488 d2:512 | 0 | bun:d1=13496, bun:d2=13516 | 27012 | yes |
| d | d-balanced | run06 | d1:512 d2:488 | 0 | bun:d1=13411, bun:d2=13539 | 26950 | yes |
| d | d-balanced | run08 | d1:532 d2:468 | 0 | bun:d1=13492, bun:d2=13290 | 26782 | yes |
| d | d-balanced | run10 | d1:475 d2:525 | 0 | bun:d1=13409, bun:d2=13465 | 26874 | yes |
| d | d-negctl | run02 | d1:1000 d2:0 | 0 | bun:d1=13610 | 13610 | NO |
| d | d-negctl | run04 | d1:1000 d2:0 | 0 | bun:d1=13582 | 13582 | NO |
| d | d-negctl | run06 | d1:1000 d2:0 | 0 | bun:d1=13406 | 13406 | NO |
| d | d-negctl | run08 | d1:1000 d2:0 | 0 | bun:d1=12898 | 12898 | NO |
| d | d-negctl | run10 | d1:1000 d2:0 | 0 | bun:d1=12999 | 12999 | NO |

Summary (balanced phases): min / median / max of the busiest instance count, errors, PSS total kB

| variant | runs | busiest instance (of 1000) | errors | PSS total kB | runs passing S3 E4 |
|---|---|---|---|---|---|
| control (1 instance) | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 29366 / 31200 / 31790 | n/a (control) |
| (a) node:http reusePort x2 | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 30235 / 31542 / 32940 | 0/5 |
| (b0) node:cluster via runtime role | 5 | 0 / 0 / 0 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 0/5 |
| (b) node:cluster, BUN_BE_BUN=1 | 5 | 500 / 507 / 512 | 0 / 0 / 0 | 50295 / 50333 / 51081 | 5/5 |
| (c) TCP proxy + 2 backends | 5 | 500 / 500 / 500 | 0 / 0 / 0 | 63178 / 63687 / 65352 | 5/5 |
| (d) Bun.serve reusePort x2 | 5 | 502 / 512 / 532 | 0 / 0 / 0 | 26746 / 26874 / 27012 | 5/5 |

### Part 2: two processes, 1000 inserts each, BEGIN IMMEDIATE, busy_timeout 5000

| variant | run | SQLITE_BUSY / errors w1 | errors w2 | rows ok w1 / w2 | final count | distinct (proc,seq) | integrity | total wall ms | writer wall ms w1 / w2 |
|---|---|---|---|---|---|---|---|---|---|
| sql-del (delete) | run02 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2243 | 1035 / 2243 |
| sql-del (delete) | run04 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2447 | 2447 / 1181 |
| sql-del (delete) | run06 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2511 | 2511 / 1224 |
| sql-del (delete) | run08 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1727 | 1726 / 881 |
| sql-del (delete) | run10 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1827 | 1825 / 824 |
| sql-wal (wal) | run02 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 702 | 481 / 702 |
| sql-wal (wal) | run04 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 651 | 651 / 520 |
| sql-wal (wal) | run06 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1046 | 1046 / 910 |
| sql-wal (wal) | run08 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 812 | 544 / 812 |
| sql-wal (wal) | run10 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 874 | 727 / 874 |

Summary: total wall ms min / median / max, ratio to journal_mode delete (median)

- sql-del: 1727 / 2243 / 2511 (n=5), ratio 1.00
- sql-wal: 651 / 812 / 1046 (n=5), ratio 0.36
