-- The post-videos bucket allowing more than the server accepts (300 MiB with SP-PRODUCT-007 extended video, 110 MB before).
update storage.buckets set file_size_limit = 314572801 where id = 'post-videos';
