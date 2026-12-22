create table job_posts (
 job uuid primary key references jobs,
 title text not null check(length(title)<=80),
 description text not null check(length(description)<=600),
 estimate int not null check(estimate in (15,30,45,60)),
 pin_x int check(pin_x between 0 and 1000),
 pin_y int check(pin_y between 0 and 1000),
 check ((pin_x is null)=(pin_y is null))
);
create trigger immutable before update or delete on job_posts for each statement execute function protect_history();
